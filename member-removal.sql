-- Apply once after beta.sql. Remove membership, retain the account and its data for recovery.
begin;
create table shop_private.removed (
 like shop_private.members including defaults,
 primary key(id), foreign key(id) references auth.users(id) on delete cascade,
 removed_at timestamptz not null default now(), check(not manager)
);
alter table shop_private.removed enable row level security;
revoke all on shop_private.removed from public,anon,authenticated;

create function shop_private.is_active() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from shop_private.members where id=auth.uid())
$$;
revoke all on function shop_private.is_active() from public,anon;
grant execute on function shop_private.is_active() to authenticated;
create policy shop_active_products on public.saved_products as restrictive for all to authenticated
 using((select shop_private.is_active())) with check((select shop_private.is_active()));
create policy shop_active_inventory on public.inventory_products as restrictive for all to authenticated
 using((select shop_private.is_active())) with check((select shop_private.is_active()));
create policy shop_active_covers on storage.objects as restrictive for all to authenticated
 using(bucket_id<>'shop-covers' or (select shop_private.is_active()))
 with check(bucket_id<>'shop-covers' or (select shop_private.is_active()));

alter function public.shop_account(text,jsonb) set schema shop_private;
revoke all on function shop_private.shop_account(text,jsonb) from public,anon,authenticated;
create function public.shop_account(action text default 'read', args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); target uuid; admin boolean; output jsonb; archived jsonb;
 retained bigint; pending int; allocated bigint;
begin
 if action in ('remove','restore','quota','invite','revoke') then
   perform pg_advisory_xact_lock(384381);
 end if;
 select manager into admin from shop_private.members where id=actor;
 if not found then raise exception '사용자 목록에서 삭제된 계정입니다. 매장 관리자에게 복구를 요청하세요.'; end if;
 if action in ('remove','restore') then
   if not admin then raise exception '관리자만 회원을 관리할 수 있습니다.'; end if;
   target:=(args->>'id')::uuid;
   if target is null or target=actor then raise exception '본인 계정은 삭제할 수 없습니다.'; end if;
   if action='remove' then
     with moved as (delete from shop_private.members m using auth.users u
       where m.id=target and not m.manager and m.id=u.id and u.email=args->>'email' returning m.*)
     insert into shop_private.removed select moved.*,now() from moved;
   else
     with moved as (delete from shop_private.removed where id=target and not manager returning *)
     insert into shop_private.members(id,shop,notice,instagram,plan,manager,quota)
       select id,shop,notice,instagram,plan,false,quota from moved;
   end if;
   if not found then raise exception '회원 정보가 바뀌었습니다. 새로고침 후 확인하세요.'; end if;
   output:='{}'::jsonb;
 else
   output:=shop_private.shop_account(action,args);
 end if;
 if admin and action in ('usage','invite','quota','restore') then
   select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'email',u.email,'shop',r.shop,'bytes',r.bytes,'quota',r.quota,'removed_at',r.removed_at) order by r.removed_at desc),'[]'::jsonb),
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
