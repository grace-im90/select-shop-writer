-- Apply once after member-removal.sql. No user data is purged by installation.
begin;
alter table shop_private.removed add column purging boolean not null default false,
 add column purged_at timestamptz;

-- Permit only the Storage remove() operation, never download or listing.
create function shop_private.can_purge(object_name text) returns boolean
language sql stable security definer set search_path='' as $$
 select storage.allow_only_operation('storage.object.delete_many')
 and exists(select 1 from shop_private.members where id=auth.uid() and manager)
 and exists(select 1 from shop_private.removed r where r.purging and not r.manager
  and r.id::text=split_part(object_name,'/',1) and r.id<>auth.uid()
  and not exists(select 1 from shop_private.members m where m.id=r.id))
$$;
revoke all on function shop_private.can_purge(text) from public,anon;
grant execute on function shop_private.can_purge(text) to authenticated;
alter policy shop_photos_scope on storage.objects
 using(bucket_id<>'shop-covers' or split_part(name,'/',1)=auth.uid()::text or shop_private.can_purge(name));
create policy shop_purge_select on storage.objects for select to authenticated
 using(bucket_id='shop-covers' and shop_private.can_purge(name));
create policy shop_purge_delete on storage.objects for delete to authenticated
 using(bucket_id='shop-covers' and shop_private.can_purge(name));

create or replace function public.shop_account(action text default 'read', args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); target uuid; admin boolean; output jsonb; archived jsonb;
 retained bigint; pending int; allocated bigint;
begin
 if action in ('remove','restore','quota','invite','revoke','purge') then
   perform pg_advisory_xact_lock(384381);
 end if;
 select manager into admin from shop_private.members where id=actor;
 if not found then raise exception '사용자 목록에서 삭제된 계정입니다. 매장 관리자에게 복구를 요청하세요.'; end if;
 if action='purge' then
   if not admin then raise exception '관리자 권한이 필요합니다.'; end if;
   target:=(args->>'id')::uuid;
   perform 1 from shop_private.removed r join auth.users u on u.id=r.id
     where r.id=target and target<>actor and not r.manager and r.purged_at is null
       and r.removed_at=(args->>'removed_at')::timestamptz and u.email=args->>'email'
       and not exists(select 1 from shop_private.members where id=target)
     for update of r;
   if not found then raise exception '삭제 대상이 변경됐습니다. 새로고침 후 다시 확인하세요.'; end if;
   -- Once files start disappearing, keep restoration locked until a retry finishes.
   update shop_private.removed set purging=true where id=target;
   select jsonb_agg(f.name) into output from (
     select name from storage.objects where bucket_id='shop-covers'
     and split_part(name,'/',1)=target::text order by name limit 100
   ) f;
   if output is not null then return jsonb_build_object('paths',output); end if;
   delete from public.inventory_products where user_id=target;
   delete from public.saved_products where user_id=target;
   update shop_private.removed set shop='내 매장',notice=null,instagram='',purging=false,purged_at=now() where id=target;
   return jsonb_build_object('done',true);
 end if;
 if action in ('remove','restore') then
   if not admin then raise exception '관리자만 회원을 관리할 수 있습니다.'; end if;
   target:=(args->>'id')::uuid;
   if target is null or target=actor then raise exception '본인 계정은 삭제할 수 없습니다.'; end if;
   if action='remove' then
     with moved as (delete from shop_private.members m using auth.users u
       where m.id=target and not m.manager and m.id=u.id and u.email=args->>'email' returning m.*)
     insert into shop_private.removed(id,shop,notice,instagram,plan,manager,quota) select moved.* from moved;
   else
     with moved as (delete from shop_private.removed where id=target and not manager and not purging returning *)
     insert into shop_private.members(id,shop,notice,instagram,plan,manager,quota)
       select id,shop,notice,instagram,plan,false,quota from moved;
   end if;
   if not found then raise exception '회원 정보가 바뀌었습니다. 새로고침 후 확인하세요.'; end if;
   output:='{}'::jsonb;
 else
   output:=shop_private.shop_account(action,args);
 end if;
 if admin and action in ('usage','invite','quota','restore') then
   select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'email',u.email,'shop',r.shop,'bytes',r.bytes,'quota',r.quota,'removed_at',r.removed_at,
      'purging',r.purging,'purged_at',r.purged_at,
      'records',(select count(*) from public.saved_products where user_id=r.id),
      'inventory',(select count(*) from public.inventory_products where user_id=r.id),
      'files',(select count(*) from storage.objects where bucket_id='shop-covers' and split_part(name,'/',1)=r.id::text)) order by r.removed_at desc),'[]'::jsonb),
     coalesce(sum(r.bytes),0) into archived,retained
   from (select d.*,shop_private.usage_bytes(d.id) as bytes from shop_private.removed d) r join auth.users u on u.id=r.id;
   select count(*) into pending from shop_private.invites where expires>now();
   select sum(quota)*1000000::bigint + pending*200000000::bigint + retained into allocated from shop_private.members;
   if action='usage' then
     output:=output||jsonb_build_object('removed',archived,'allocated',allocated);
   elsif allocated>800000000 or (select count(*) from shop_private.members)+pending>4 then
     raise exception '초대분과 보관 사진을 포함한 용량 또는 인원 한도를 확인하세요.';
   end if;
 end if;
 return output;
end $$;
revoke all on function public.shop_account(text,jsonb) from public,anon;
grant execute on function public.shop_account(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
