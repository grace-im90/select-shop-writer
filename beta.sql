-- Run once on the dedicated shop project after verifying the ledger backup.
begin;
create schema if not exists shop_private;
revoke all on schema shop_private from public, anon, authenticated;
create table shop_private.members(
 id uuid primary key references auth.users on delete cascade,
 shop text not null default '내 매장', notice text, instagram text not null default '',
 plan text not null default 'free', manager boolean not null default false,
 quota int not null default 200 check(quota between 1 and 800));
create table shop_private.invites(
 code uuid primary key default gen_random_uuid(), expires timestamptz not null default now()+interval '7 days');
alter table shop_private.members enable row level security;
alter table shop_private.invites enable row level security;
revoke all on shop_private.members, shop_private.invites from public,anon,authenticated;
do $$
declare who uuid;
begin
 if (select count(*) from auth.users)<>1 or (select count(distinct user_id) from public.saved_products)<>1 then
   raise exception 'Check existing accounts before assigning shop administrator';
 end if;
 select user_id into who from public.saved_products limit 1;
 insert into shop_private.members(id,shop,manager) values(who,'셀렉상회',true);
end $$;

create function shop_private.join_shop() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(384381);
 if new.email is null or (select count(*) from shop_private.members)>=4
    or (select sum(quota) from shop_private.members)>600 then raise exception 'no seat'; end if;
 delete from shop_private.invites where code::text=new.raw_user_meta_data->>'shop_invite' and expires>now();
 if not found then raise exception 'invitation required'; end if;
 insert into shop_private.members(id) values(new.id);
 return new;
end $$;
create trigger shop_registration after insert on auth.users for each row execute function shop_private.join_shop();

alter table public.saved_products enable row level security;
alter table public.inventory_products enable row level security;
create policy shop_saved_owner on public.saved_products as restrictive for all to public
 using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy shop_inventory_owner on public.inventory_products as restrictive for all to public
 using(user_id=auth.uid()) with check(user_id=auth.uid());
create index if not exists shop_saved_uid on public.saved_products(user_id);

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('shop-covers','shop-covers',false,120000,array['image/webp','image/jpeg']);
create function shop_private.usage_bytes(who uuid) returns bigint language sql stable security definer set search_path='' as $$
 select coalesce(sum(coalesce((metadata->>'size')::bigint,120000)),0)::bigint from storage.objects
 where bucket_id='shop-covers' and split_part(name,'/',1)=who::text
$$;
create function public.shop_upload_ok(object_name text) returns boolean language plpgsql volatile security definer set search_path='' as $$
declare who uuid:=auth.uid(); cap int;
begin
 if who is null or split_part(object_name,'/',1)<>who::text or object_name !~ '^[a-f0-9-]+/[a-f0-9]{64}-(full|mini)$' then return false; end if;
 select quota into cap from shop_private.members where id=who for update;
 return coalesce(shop_private.usage_bytes(who)+120000<=cap*1000000,false);
end $$;
create policy shop_photos_read on storage.objects for select to authenticated
 using(bucket_id='shop-covers' and split_part(name,'/',1)=auth.uid()::text);
create policy shop_photos_create on storage.objects for insert to authenticated
 with check(bucket_id='shop-covers' and public.shop_upload_ok(name));
create policy shop_photos_scope on storage.objects as restrictive for all to public
 using(bucket_id<>'shop-covers' or split_part(name,'/',1)=auth.uid()::text)
 with check(bucket_id<>'shop-covers' or split_part(name,'/',1)=auth.uid()::text);
create policy shop_photos_cap on storage.objects as restrictive for insert to public
 with check(bucket_id<>'shop-covers' or public.shop_upload_ok(name));
create policy shop_photos_fixed on storage.objects as restrictive for update to public
 using(bucket_id<>'shop-covers') with check(bucket_id<>'shop-covers');

create policy shop_remove_unused on storage.objects for delete to authenticated
 using(bucket_id='shop-covers' and split_part(name,'/',1)=auth.uid()::text and created_at<now()-interval '1 day'
 and not exists(select 1 from public.saved_products s where s.user_id=auth.uid() and s.measurements#>>'{__productImage,path}'=left(storage.objects.name,-5)));
create function public.shop_account(action text default 'read',args jsonb default '{}') returns jsonb
 language plpgsql security definer set search_path='' as $$
declare me shop_private.members; result jsonb; invitation uuid; target uuid; amount int;
begin
 select * into strict me from shop_private.members where id=auth.uid();
 if action='unused' then
   return (select coalesce(jsonb_agg(o.name),'[]'::jsonb) from storage.objects o where o.bucket_id='shop-covers'
     and split_part(o.name,'/',1)=me.id::text and o.created_at<now()-interval '1 day'
     and not exists(select 1 from public.saved_products s where s.user_id=me.id and s.measurements#>>'{__productImage,path}'=left(o.name,-5)));
 end if;
 if action='save' then
   update shop_private.members set shop=coalesce(nullif(left(trim(args->>'shop'),32),''),'내 매장'),
   instagram=left(coalesce(args->>'instagram',''),30), notice=left(coalesce(args->>'notice',''),2400)
   where id=me.id returning * into me;
 elsif action not in ('read','usage') then
   if not me.manager then raise exception 'administrator required'; end if;
   perform pg_advisory_xact_lock(384381);
   if action='invite' then
     if (select count(*) from shop_private.members)+(select count(*) from shop_private.invites where expires>now())>=4
       or (select sum(quota) from shop_private.members)+200*(1+(select count(*) from shop_private.invites where expires>now()))>800 then
       raise exception '초대 좌석 또는 배정 가능한 용량이 부족합니다.'; end if;
     insert into shop_private.invites default values returning code into invitation;
   elsif action='revoke' then delete from shop_private.invites where code=(args->>'code')::uuid;
   elsif action='quota' then
     target:=(args->>'id')::uuid; amount:=(args->>'mb')::int;
     perform 1 from shop_private.members where id=target for update;
     if not found or amount not between 1 and 800 or amount*1000000<shop_private.usage_bytes(target)
       or (select coalesce(sum(quota),0) from shop_private.members where id<>target)+amount+200*(select count(*) from shop_private.invites where expires>now())>800 then
       raise exception '현재 사용량과 초대분을 포함해 총 800MB 이내로 배정하세요.'; end if;
     update shop_private.members set quota=amount where id=target;
   else raise exception 'invalid operation'; end if;
 end if;
 result:=to_jsonb(me)||jsonb_build_object('bytes',shop_private.usage_bytes(me.id));
 if action='usage' then
   result:=result||jsonb_build_object('records',(select count(*) from public.saved_products where user_id=me.id),
    'files',(select count(*) from storage.objects where bucket_id='shop-covers' and split_part(name,'/',1)=me.id::text and name like '%-full'),
    'legacy',(select count(*) from public.saved_products where user_id=me.id and (measurements->'__productImage'->>'src' like 'data:image/%' or measurements->'__draft'->'productImage'->>'src' like 'data:image/%')));
   if me.manager then
    result:=result||jsonb_build_object('db',pg_database_size(current_database()),
     'members',(select jsonb_agg(jsonb_build_object('id',m.id,'shop',m.shop,'email',u.email,'quota',m.quota,'bytes',shop_private.usage_bytes(m.id)) order by m.manager desc,m.shop) from shop_private.members m join auth.users u on u.id=m.id),
     'invites',(select coalesce(jsonb_agg(i),'[]'::jsonb) from shop_private.invites i where expires>now()));
   end if;
 end if;
 return result;
end $$;

-- Keep legacy covers editable but reject new inline image data from older clients.
create function shop_private.check_cover() returns trigger language plpgsql set search_path='' as $$
declare cover jsonb:=new.measurements->'__productImage'; path text:=cover->>'path';
begin
 if tg_op='UPDATE' then
   if cover is not distinct from old.measurements->'__productImage' then cover:=null; end if;
 end if;
 if path is not null and (split_part(path,'/',1)<>new.user_id::text or path !~ '^[a-f0-9-]+/[a-f0-9]{64}$') then raise exception 'invalid cover'; end if;
 if coalesce(cover::text,'') like '%data:image/%' or (coalesce((new.measurements#>'{__draft,productImage}')::text,'') like '%data:image/%' and (tg_op='INSERT' or new.measurements#>'{__draft,productImage}' is distinct from old.measurements#>'{__draft,productImage}'))
 or coalesce((new.measurements->'__bunjangPhotos')::text,'') like '%data:image/%' then raise exception '새 버전에서 사진을 다시 저장하세요.'; end if;
 return new;
end $$;
create trigger shop_cover_check before insert or update of measurements on public.saved_products for each row execute function shop_private.check_cover();
revoke all on function public.shop_account(text,jsonb),public.shop_upload_ok(text) from public,anon;
grant execute on function public.shop_account(text,jsonb),public.shop_upload_ok(text) to authenticated;
revoke all on all functions in schema shop_private from public,anon,authenticated;
create function public.shop_beta_ready() returns boolean language sql immutable as $$select true$$;
grant execute on function public.shop_beta_ready() to anon,authenticated;
notify pgrst,'reload schema';
commit;
