
alter table gfh_private.staff_accounts add column access_since timestamptz;
update gfh_private.staff_accounts set access_since=activated_at where activated_at is not null;
alter table gfh_private.staff_accounts add constraint gfh_staff_access_since_check check((user_id is not null)=(access_since is not null));
create function gfh_private.staff_access_epoch() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.status='active' and old.status is distinct from 'active' then
 new.access_since:=clock_timestamp();
 else
 new.access_since:=old.access_since;
 end if;
 return new;
end; $$;
revoke all on function gfh_private.staff_access_epoch() from public,anon,authenticated,service_role;
create trigger gfh_staff_access_epoch before update on gfh_private.staff_accounts for each row execute function gfh_private.staff_access_epoch();

create or replace function gfh_private.pos_employee_actor() returns text
language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_session text:=auth.jwt()->>'session_id'; v_role text; v_email text; v_session_created timestamptz; v_access_since timestamptz;
begin
 if pg_catalog.current_setting('role',true) is distinct from 'authenticated' or v_uid is null then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 select r.role,lower(btrim(u.email)) into v_role,v_email from auth.users u join public.user_roles r on r.user_id=u.id
 where u.id=v_uid and r.role in ('admin','staff') and u.email_confirmed_at is not null and nullif(btrim(u.email),'') is not null and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()) for share of u,r;
 if not found then raise exception 'GFH_POS_ACCESS_DENIED' using errcode='42501'; end if;
 if v_session is null or v_session !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 select s.created_at into v_session_created from auth.sessions s where s.id=v_session::uuid and s.user_id=v_uid and (s.not_after is null or s.not_after>clock_timestamp()) for key share of s;
 if not found then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 if v_role='staff' then
 select a.access_since into v_access_since from gfh_private.staff_accounts a where a.user_id=v_uid and a.email=v_email and a.status='active' for share;
 if not found then raise exception 'GFH_STAFF_INACTIVE' using errcode='42501'; end if;
 if v_access_since is null or v_session_created is null or v_session_created<v_access_since then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 end if;
 return v_role;
end; $$;
revoke all on function gfh_private.pos_employee_actor() from public,anon,authenticated,service_role;

-- Remove a static-analysis-only unused declaration without changing sale logic.
do $patch$
declare v_definition text;
begin
 v_definition:=pg_get_functiondef('gfh_private.pos_sale_core(uuid,text,uuid,jsonb)'::regprocedure);
 if strpos(v_definition,' v_required bigint;')=0 then raise exception 'Expected POS declaration not found'; end if;
 execute replace(v_definition,' v_required bigint;','');
end; $patch$;
revoke all on function gfh_private.pos_sale_core(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
