-- Apply after member-purge.sql. Existing shops keep the previous choices.
begin;
alter table shop_private.members add column locations text[] not null default array['1호점','2호점','창고'];
alter table shop_private.removed add column locations text[] not null default array['1호점','2호점','창고'];
alter table shop_private.members alter column locations set default array['매장','창고'];
create or replace function public.shop_account(action text default 'read', args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); target uuid; admin boolean; output jsonb; archived jsonb;
 retained bigint; pending int; allocated bigint; names text[];
begin
 if action in ('remove','restore','quota','invite','revoke','purge') then
   perform pg_advisory_xact_lock(384381);
 end if;
 select manager into admin from shop_private.members where id=actor;
 if not found then raise exception '사용자 목록에서 삭제된 계정입니다. 매장 관리자에게 복구를 요청하세요.'; end if;
 if action='locations' then
   if jsonb_typeof(args->'locations') is distinct from 'array'
     or jsonb_array_length(args->'locations') not between 1 and 50 then
     raise exception '보관 위치는 1~50개까지 등록할 수 있습니다.'; end if;
   if exists(select 1 from jsonb_array_elements(args->'locations') x where jsonb_typeof(x)<>'string') then
     raise exception '위치 이름을 입력하세요.'; end if;
   names:=array(select btrim(value) from jsonb_array_elements_text(args->'locations'));
   if exists(select 1 from unnest(names) n where length(n) not between 1 and 30 or n ~ '[[:cntrl:]]')
     or cardinality(names)<>(select count(distinct lower(n)) from unnest(names) n) then
     raise exception '위치 이름은 중복 없이 1~30자로 입력하세요.'; end if;
   update shop_private.members set locations=names where id=actor and to_jsonb(locations)=args->'previous';
   if not found then raise exception '다른 화면에서 설정이 변경되었습니다. 새로고침 후 다시 시도하세요.'; end if;
   return jsonb_build_object('locations',names);
 end if;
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
   update shop_private.removed set shop='내 매장',locations=array['매장','창고'],notice=null,instagram='',purging=false,purged_at=now() where id=target;
   return jsonb_build_object('done',true);
 end if;
 if action in ('remove','restore') then
   if not admin then raise exception '관리자만 회원을 관리할 수 있습니다.'; end if;
   target:=(args->>'id')::uuid;
   if target is null or target=actor then raise exception '본인 계정은 삭제할 수 없습니다.'; end if;
   if action='remove' then
     with moved as (delete from shop_private.members m using auth.users u
       where m.id=target and not m.manager and m.id=u.id and u.email=args->>'email' returning m.*)
     insert into shop_private.removed(id,shop,notice,instagram,plan,manager,quota,locations) select moved.* from moved;
   else
     with moved as (delete from shop_private.removed where id=target and not manager and not purging returning *)
     insert into shop_private.members(id,shop,notice,instagram,plan,manager,quota,locations)
       select id,shop,notice,instagram,plan,false,quota,locations from moved;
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
