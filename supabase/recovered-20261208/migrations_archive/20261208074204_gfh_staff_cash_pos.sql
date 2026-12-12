
-- Least-privilege cashier accounts. Registration does not grant staff privileges.
create table gfh_private.staff_accounts (
 id uuid primary key,
 email text not null unique check(email=lower(btrim(email)) and length(email) between 3 and 254),
 display_name text not null check(length(btrim(display_name)) between 1 and 180),
 user_id uuid unique references public.profiles(id),
 status text not null default 'invited' check(status in ('invited','active','suspended','cancelled')),
 row_version bigint not null default 1 check(row_version>=1),
 created_by uuid not null references public.profiles(id),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 activated_at timestamptz,
 status_reason text,
 check((status in ('active','suspended'))=(user_id is not null)),
 check((user_id is not null)=(activated_at is not null))
);
alter table gfh_private.staff_accounts enable row level security;
revoke all on gfh_private.staff_accounts from public,anon,authenticated,service_role;
create trigger gfh_row_version before update on gfh_private.staff_accounts for each row execute function gfh_private.admin_row_version();

-- Link a walk-in sale to the exact physical batches and original cost bases.
alter table public.sale_items add constraint gfh_sale_item_variant_uq unique(id,variant_id);
create table public.sale_stock_allocations(
 id uuid primary key default gen_random_uuid(),
 sale_item_id uuid not null,
 batch_id uuid not null,
 variant_id uuid not null,
 quantity_pieces integer not null check(quantity_pieces>0),
 purchase_unit_cost numeric(12,2),
 purchase_pieces_per_unit integer,
 created_at timestamptz not null default clock_timestamp(),
 unique(sale_item_id,batch_id),
 foreign key(sale_item_id,variant_id) references public.sale_items(id,variant_id),
 foreign key(batch_id,variant_id) references public.stock_batches(id,variant_id),
 check((purchase_unit_cost is null and purchase_pieces_per_unit is null) or
 (purchase_unit_cost is not null and purchase_unit_cost>0 and purchase_unit_cost<>'NaN'::numeric and purchase_pieces_per_unit is not null and purchase_pieces_per_unit>1))
);
create index gfh_sale_allocations_batch_idx on public.sale_stock_allocations(batch_id);
alter table public.sale_stock_allocations enable row level security;
revoke all on public.sale_stock_allocations from public,anon,authenticated,service_role;

alter table public.stock_movements add column sale_stock_allocation_id uuid unique references public.sale_stock_allocations(id),
 add constraint gfh_pos_movement_check check(sale_stock_allocation_id is null or
 (movement_type='sale' and quantity_change<0 and reserved_change=0 and order_id is null and workflow_event_id is null));
create unique index gfh_one_confirmed_walk_in_payment on public.payments(sale_id) where sale_id is not null and payment_status='confirmed';
create index gfh_sales_channel_actor_created_idx on public.sales(sales_channel,processed_by,created_at desc,id desc);
create index gfh_sales_channel_created_idx on public.sales(sales_channel,created_at desc,id desc);

create table gfh_private.pos_cash_receipts(
 sale_id uuid primary key,
 sales_channel text not null default 'walk_in' check(sales_channel='walk_in'),
 payment_id uuid not null unique references public.payments(id),
 operator_name text not null check(length(btrim(operator_name))>0),
 cash_received numeric(12,2) not null check(cash_received>0 and cash_received<>'NaN'::numeric),
 change_given numeric(12,2) not null check(change_given>=0 and change_given<cash_received),
 created_at timestamptz not null default clock_timestamp(),
 foreign key(sale_id,sales_channel) references public.sales(id,sales_channel)
);
alter table gfh_private.pos_cash_receipts enable row level security;
revoke all on gfh_private.pos_cash_receipts from public,anon,authenticated,service_role;

-- Make legacy admin reads enforce the same live-session requirement.
create or replace function gfh_private.require_admin() returns uuid
language plpgsql stable security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_session text:=auth.jwt()->>'session_id';
begin
 if pg_catalog.current_setting('role',true) is distinct from 'authenticated' or v_uid is null then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 if not exists(select 1 from auth.users u join public.user_roles r on r.user_id=u.id where u.id=v_uid and r.role='admin' and u.email_confirmed_at is not null and nullif(btrim(u.email),'') is not null and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())) then raise exception 'GFH_ADMIN_REQUIRED' using errcode='42501'; end if;
 if v_session is null or v_session !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 if not exists(select 1 from auth.sessions s where s.id=v_session::uuid and s.user_id=v_uid and (s.not_after is null or s.not_after>now())) then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 return v_uid;
end; $$;

-- Staff eligibility is tied to the explicitly approved identity and email,
-- not to editable user metadata or a client-side permission flag.
create function gfh_private.pos_employee_actor() returns text
language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_session text:=auth.jwt()->>'session_id'; v_role text; v_email text;
begin
 if pg_catalog.current_setting('role',true) is distinct from 'authenticated' or v_uid is null then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 select r.role,lower(btrim(u.email)) into v_role,v_email from auth.users u join public.user_roles r on r.user_id=u.id
 where u.id=v_uid and r.role in ('admin','staff') and u.email_confirmed_at is not null and nullif(btrim(u.email),'') is not null and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()) for share of u,r;
 if not found then raise exception 'GFH_POS_ACCESS_DENIED' using errcode='42501'; end if;
 if v_session is null or v_session !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 perform 1 from auth.sessions s where s.id=v_session::uuid and s.user_id=v_uid and (s.not_after is null or s.not_after>clock_timestamp()) for key share of s;
 if not found then raise exception 'GFH_AUTH_REQUIRED' using errcode='42501'; end if;
 if v_role='staff' then
 perform 1 from gfh_private.staff_accounts a where a.user_id=v_uid and a.email=v_email and a.status='active' for share;
 if not found then raise exception 'GFH_STAFF_INACTIVE' using errcode='42501'; end if;
 end if;
 return v_role;
end; $$;

create function gfh_private.staff_ready(p_email text,p_created_at timestamptz) returns boolean
language sql stable set search_path='' as $$
select exists(
 select 1 from auth.users u join public.user_roles r on r.user_id=u.id
 where lower(btrim(u.email))=p_email and u.created_at>=p_created_at and u.email_confirmed_at is not null
 and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 and r.role='customer'
 and not exists(select 1 from public.orders o where o.customer_id=u.id)
 and not exists(select 1 from public.addresses a where a.user_id=u.id)
 and not exists(select 1 from gfh_private.checkout_requests q where q.customer_id=u.id)
 and not exists(select 1 from gfh_private.staff_accounts a where a.user_id=u.id)
);
$$;

create function gfh_private.staff_row(p_id uuid) returns jsonb
language sql stable set search_path='' as $$
select to_jsonb(a)||jsonb_build_object('enrollment_ready',case when a.status='invited' then gfh_private.staff_ready(a.email,a.created_at) else false end,
 'login_eligible',case when a.status='active' then exists(select 1 from auth.users u join public.user_roles r on r.user_id=u.id where u.id=a.user_id and lower(btrim(u.email))=a.email and r.role='staff' and u.email_confirmed_at is not null and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())) else false end,
 'sales_count',(select count(*) from public.sales s where s.sales_channel='walk_in' and s.processed_by=a.user_id))
from gfh_private.staff_accounts a where a.id=p_id;
$$;

create function gfh_private.staff_invite_core(p_actor uuid,p_request_id uuid,p_id uuid,p_data jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare v_email text; v_name text; v_replay jsonb;
begin
 if p_id is null then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 perform gfh_private.catalog_keys(p_data,array['email','display_name']);
 v_email:=lower(gfh_private.catalog_text(p_data,'email',254,false));
 v_name:=gfh_private.catalog_text(p_data,'display_name',180,false);
 if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'GFH_INVALID_STAFF_EMAIL' using errcode='22023'; end if;
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','staff_invite','id',p_id,'data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 if exists(select 1 from auth.users u where lower(btrim(u.email))=v_email) then raise exception 'GFH_STAFF_EMAIL_ALREADY_REGISTERED' using errcode='22023'; end if;
 insert into gfh_private.staff_accounts(id,email,display_name,created_by) values(p_id,v_email,v_name,p_actor);
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details) values(p_actor,'staff_invite','staff',p_id,'Created staff enrollment record',jsonb_build_object('request_id',p_request_id,'email',v_email,'role','staff','status','invited'));
 return gfh_private.admin_finish_request(p_actor,p_request_id,jsonb_build_object('staff',gfh_private.staff_row(p_id)));
exception when unique_violation then raise exception 'GFH_STAFF_DUPLICATE' using errcode='22023';
end; $$;

create function gfh_private.staff_action_core(p_actor uuid,p_request_id uuid,p_id uuid,p_expected_version bigint,p_action text,p_data jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare v_old gfh_private.staff_accounts%rowtype; v_replay jsonb; v_reason text; v_name text; v_uid uuid; v_status text; v_now timestamptz:=clock_timestamp();
begin
 if p_id is null or p_expected_version is null or p_expected_version<1 or p_action is null or p_action not in ('activate','suspend','reactivate','cancel_invite','reopen_invite','rename') then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 if p_action='rename' then
 perform gfh_private.catalog_keys(p_data,array['display_name']); v_name:=gfh_private.catalog_text(p_data,'display_name',180,false);
 else
 perform gfh_private.catalog_keys(p_data,array['reason']); v_reason:=gfh_private.catalog_text(p_data,'reason',500,false);
 end if;
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','staff_action','id',p_id,'version',p_expected_version,'action',p_action,'data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 -- For linked staff, lock the identity before the staff record: same lock order as POS.
 select a.user_id into v_uid from gfh_private.staff_accounts a where a.id=p_id;
 if v_uid is not null then
 perform u.id from auth.users u where u.id=v_uid for share of u;
 perform r.user_id from public.user_roles r where r.user_id=v_uid for share of r;
 end if;
 select * into v_old from gfh_private.staff_accounts where id=p_id for update;
 if not found then raise exception 'GFH_STAFF_NOT_FOUND' using errcode='22023'; end if;
 if v_old.row_version<>p_expected_version then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 v_status:=v_old.status;
 if p_action='activate' then
 if v_old.status<>'invited' then raise exception 'GFH_INVALID_STAFF_TRANSITION' using errcode='22023'; end if;
 -- The admin chooses an invitation created BEFORE a verified dedicated account.
 -- Existing customers cannot be selected and customer history disqualifies enrollment.
 select u.id into v_uid from auth.users u join public.user_roles r on r.user_id=u.id
 where lower(btrim(u.email))=v_old.email and u.created_at>=v_old.created_at and u.email_confirmed_at is not null
 and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()) and r.role='customer'
 for update of u,r;
 if not found or v_uid=p_actor or not gfh_private.staff_ready(v_old.email,v_old.created_at) then raise exception 'GFH_STAFF_ENROLLMENT_NOT_READY' using errcode='22023'; end if;
 update public.user_roles set role='staff' where user_id=v_uid and role='customer';
 if not found then raise exception 'GFH_STAFF_ENROLLMENT_NOT_READY' using errcode='22023'; end if;
 v_status:='active';
 update gfh_private.staff_accounts set user_id=v_uid,status=v_status,activated_at=v_now,status_reason=v_reason,updated_at=v_now where id=p_id;
 elsif p_action='suspend' then
 if v_old.status<>'active' then raise exception 'GFH_INVALID_STAFF_TRANSITION' using errcode='22023'; end if;
 v_status:='suspended';
 update gfh_private.staff_accounts set status=v_status,status_reason=v_reason,updated_at=v_now where id=p_id;
 elsif p_action='reactivate' then
 if v_old.status<>'suspended' then raise exception 'GFH_INVALID_STAFF_TRANSITION' using errcode='22023'; end if;
 if not exists(select 1 from auth.users u join public.user_roles r on r.user_id=u.id where u.id=v_old.user_id and lower(btrim(u.email))=v_old.email and r.role='staff' and u.email_confirmed_at is not null and not u.is_anonymous and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())) then raise exception 'GFH_STAFF_ENROLLMENT_NOT_READY' using errcode='22023'; end if;
 v_status:='active';
 update gfh_private.staff_accounts set status=v_status,status_reason=v_reason,updated_at=v_now where id=p_id;
 elsif p_action='cancel_invite' then
 if v_old.status<>'invited' then raise exception 'GFH_INVALID_STAFF_TRANSITION' using errcode='22023'; end if;
 v_status:='cancelled';
 update gfh_private.staff_accounts set status=v_status,status_reason=v_reason,updated_at=v_now where id=p_id;
 elsif p_action='reopen_invite' then
 if v_old.status<>'cancelled' then raise exception 'GFH_INVALID_STAFF_TRANSITION' using errcode='22023'; end if;
 v_status:='invited';
 update gfh_private.staff_accounts set status=v_status,status_reason=v_reason,updated_at=v_now where id=p_id;
 else
 update gfh_private.staff_accounts set display_name=v_name,updated_at=v_now where id=p_id;
 end if;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details) values(p_actor,'staff_'||p_action,'staff',p_id,coalesce(v_reason,'Updated staff display name'),jsonb_build_object('request_id',p_request_id,'from_status',v_old.status,'to_status',v_status,'staff_user_id',case when p_action='activate' then v_uid else v_old.user_id end,'reason',v_reason,'display_name',v_name));
 return gfh_private.admin_finish_request(p_actor,p_request_id,jsonb_build_object('staff',gfh_private.staff_row(p_id)));
end; $$;

create function gfh_private.admin_staff_list(p_search text,p_status text,p_limit integer,p_offset integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in ('all','invited','active','suspended','cancelled') then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
 with filtered as(select a.id,a.display_name from gfh_private.staff_accounts a where (p_status='all' or a.status=p_status) and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',a.display_name,a.email)),lower(btrim(p_search)))>0)),
 page as(select * from filtered order by lower(display_name),id limit p_limit offset p_offset)
 select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'staff',(select coalesce(jsonb_agg(gfh_private.staff_row(page.id) order by lower(display_name),id),'[]'::jsonb) from page),
 'counts',(select jsonb_build_object('total',count(*),'invited',count(*) filter(where status='invited'),'active',count(*) filter(where status='active'),'suspended',count(*) filter(where status='suspended'),'cancelled',count(*) filter(where status='cancelled')) from gfh_private.staff_accounts)) into v_result;
 return v_result;
end; $$;
create function gfh_private.admin_invite_staff(p_request_id uuid,p_id uuid,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin return gfh_private.staff_invite_core(gfh_private.admin_catalog_actor(),p_request_id,p_id,p_data); end; $$;
create function gfh_private.admin_staff_action(p_request_id uuid,p_id uuid,p_expected_version bigint,p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin return gfh_private.staff_action_core(gfh_private.admin_catalog_actor(),p_request_id,p_id,p_expected_version,p_action,p_data); end; $$;

create function gfh_private.employee_access() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_role text:=gfh_private.pos_employee_actor(); v_uid uuid:=auth.uid(); v_name text; v_staff_id uuid;
begin
 if v_role='staff' then select a.id,a.display_name into v_staff_id,v_name from gfh_private.staff_accounts a where a.user_id=v_uid;
 else select coalesce(nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),''),'Administrator') into v_name from public.profiles p where p.id=v_uid; end if;
 return jsonb_build_object('user_id',v_uid,'role',v_role,'display_name',v_name,'staff_id',v_staff_id,'permissions',case when v_role='admin' then jsonb_build_array('admin_portal','pos_sell','pos_all_receipts','staff_manage') else jsonb_build_array('pos_sell','pos_own_receipts') end);
end; $$;

create function gfh_private.pos_catalog(p_search text,p_category_id uuid,p_brand_id uuid,p_limit integer,p_offset integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb; v_today date:=(now() at time zone 'Asia/Manila')::date;
begin
 perform gfh_private.pos_employee_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 with filtered as(
 select s.id selling_unit_id,s.variant_id,s.unit_name,s.pieces_per_unit,s.price unit_price,s.is_online_enabled,
 v.sku,v.variant_name,v.size_label,coalesce(v.image_path,p.image_path) image_path,p.id product_id,p.name product_name,
 b.id brand_id,b.name brand_name,c.id category_id,c.name category_name
 from public.selling_units s join public.product_variants v on v.id=s.variant_id join public.products p on p.id=v.product_id join public.brands b on b.id=p.brand_id join public.categories c on c.id=p.category_id
 where s.is_active and v.is_active and p.is_active and b.is_active and c.is_active
 and (p_category_id is null or c.id=p_category_id) and (p_brand_id is null or b.id=p_brand_id)
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',p.name,v.sku,v.variant_name,v.size_label,b.name,c.name,s.unit_name)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by lower(product_name),sku,pieces_per_unit,selling_unit_id limit p_limit offset p_offset),
 enriched as(select page.*,stock.available_pieces,stock.available_pieces/page.pieces_per_unit as available_units from page cross join lateral(select coalesce(sum(b.quantity_on_hand-b.quantity_reserved),0)::bigint available_pieces from public.stock_batches b where b.variant_id=page.variant_id and (b.expiration_date is null or b.expiration_date>v_today)) stock)
 select jsonb_build_object('today',v_today,'timezone','Asia/Manila','total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'units',(select coalesce(jsonb_agg(to_jsonb(enriched) order by lower(product_name),sku,pieces_per_unit,selling_unit_id),'[]'::jsonb) from enriched),
 'categories',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name) order by c.sort_order,c.name,c.id),'[]'::jsonb) from public.categories c where c.is_active),
 'brands',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name) order by b.name,b.id),'[]'::jsonb) from public.brands b where b.is_active))
 into v_result;
 return v_result;
end; $$;

create function gfh_private.pos_receipt_snapshot(p_sale_id uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare v_result jsonb;
begin
 select jsonb_build_object('sale',to_jsonb(s),'items',(select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at,i.id),'[]'::jsonb) from public.sale_items i where i.sale_id=s.id),
 'payment',to_jsonb(p),'cash_received',r.cash_received,'change_given',r.change_given,'operator_name',r.operator_name,'timezone','Asia/Manila')
 into v_result from public.sales s join gfh_private.pos_cash_receipts r on r.sale_id=s.id join public.payments p on p.id=r.payment_id and p.sale_id=s.id where s.id=p_sale_id and s.sales_channel='walk_in';
 if v_result is null then raise exception 'GFH_POS_SALE_NOT_FOUND' using errcode='22023'; end if;
 return v_result;
end; $$;

create function gfh_private.pos_sale_core(p_actor uuid,p_operator_name text,p_request_id uuid,p_data jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare v_name text; v_cash numeric; v_replay jsonb; v_item jsonb; v_unit uuid; v_qty integer; v_price numeric; v_items jsonb:='[]'::jsonb; v_units uuid[]:=array[]::uuid[]; v_lines jsonb; v_line record; v_variant record; v_batch record; v_required bigint; v_available bigint; v_remaining bigint; v_take integer; v_total numeric:=0; v_today date; v_now timestamptz; v_sale_id uuid; v_sale_number text; v_sale_item_id uuid; v_alloc_id uuid; v_payment_id uuid; v_result jsonb;
begin
 perform gfh_private.catalog_keys(p_data,array['customer_name','cash_received','items']);
 v_name:=gfh_private.catalog_text(p_data,'customer_name',180,true);
 v_cash:=gfh_private.catalog_price(p_data,'cash_received');
 if jsonb_typeof(p_data->'items') is distinct from 'array' then raise exception 'GFH_INVALID_POS_ITEMS' using errcode='22023'; end if;
 if jsonb_array_length(p_data->'items') not between 1 and 50 then raise exception 'GFH_INVALID_POS_ITEMS' using errcode='22023'; end if;
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','pos_sale','data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 for v_item in select value from jsonb_array_elements(p_data->'items') loop
 perform gfh_private.catalog_keys(v_item,array['selling_unit_id','quantity','expected_unit_price']);
 v_unit:=gfh_private.catalog_uuid(v_item,'selling_unit_id');
 v_qty:=gfh_private.catalog_integer(v_item,'quantity',1,2147483647);
 v_price:=gfh_private.catalog_price(v_item,'expected_unit_price');
 if v_unit=any(v_units) then raise exception 'GFH_DUPLICATE_SELLING_UNIT' using errcode='22023'; end if;
 v_units:=array_append(v_units,v_unit);
 v_items:=v_items||jsonb_build_array(jsonb_build_object('selling_unit_id',v_unit,'quantity',v_qty,'expected_unit_price',v_price));
 end loop;
 -- Identical lock hierarchy to online checkout; staff and POS never bypass reservations.
 perform s.id from public.selling_units s where s.id=any(v_units) order by s.id for share of s;
 perform v.id from public.product_variants v where v.id in(select s.variant_id from public.selling_units s where s.id=any(v_units)) order by v.id for update of v;
 perform p.id from public.products p where p.id in(select v.product_id from public.product_variants v join public.selling_units s on s.variant_id=v.id where s.id=any(v_units)) order by p.id for share of p;
 perform c.id from public.categories c where c.id in(select p.category_id from public.products p join public.product_variants v on v.product_id=p.id join public.selling_units s on s.variant_id=v.id where s.id=any(v_units)) order by c.id for share of c;
 perform b.id from public.brands b where b.id in(select p.brand_id from public.products p join public.product_variants v on v.product_id=p.id join public.selling_units s on s.variant_id=v.id where s.id=any(v_units)) order by b.id for share of b;
 select jsonb_agg(jsonb_build_object('selling_unit_id',s.id,'variant_id',v.id,'product_name',p.name,'brand_name',b.name,'variant_name',v.variant_name,'size_label',v.size_label,'unit_name',s.unit_name,'pieces_per_unit',s.pieces_per_unit,'quantity',(j->>'quantity')::integer,'unit_price',s.price,'expected_unit_price',(j->>'expected_unit_price')::numeric) order by v.id,s.id)
 into v_lines from jsonb_array_elements(v_items) j join public.selling_units s on s.id=(j->>'selling_unit_id')::uuid join public.product_variants v on v.id=s.variant_id join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id
 where s.is_active and v.is_active and p.is_active and b.is_active and c.is_active;
 if v_lines is null or jsonb_array_length(v_lines)<>cardinality(v_units) then raise exception 'GFH_ITEM_UNAVAILABLE' using errcode='22023'; end if;
 for v_line in select * from jsonb_to_recordset(v_lines) as l(quantity integer,pieces_per_unit integer,unit_price numeric,expected_unit_price numeric) loop
 if v_line.unit_price<>v_line.expected_unit_price then raise exception 'GFH_PRICE_CHANGED' using errcode='22023'; end if;
 if v_line.quantity::bigint*v_line.pieces_per_unit>2147483647 then raise exception 'GFH_STOCK_LIMIT' using errcode='22023'; end if;
 v_total:=v_total+v_line.quantity*v_line.unit_price;
 if v_total>9999999999.99 then raise exception 'GFH_ORDER_AMOUNT_TOO_LARGE' using errcode='22023'; end if;
 end loop;
 if v_cash<v_total then raise exception 'GFH_INSUFFICIENT_CASH' using errcode='22023'; end if;
 perform b.id from public.stock_batches b where b.variant_id in(select l.variant_id from jsonb_to_recordset(v_lines) as l(variant_id uuid))
 order by b.variant_id,b.expiration_date nulls last,b.received_at,b.id for update of b;
 v_now:=clock_timestamp(); v_today:=(v_now at time zone 'Asia/Manila')::date;
 for v_variant in select l.variant_id,sum(l.quantity::bigint*l.pieces_per_unit) required from jsonb_to_recordset(v_lines) as l(variant_id uuid,quantity integer,pieces_per_unit integer) group by l.variant_id order by l.variant_id loop
 if exists(select 1 from public.stock_batches b cross join lateral(select coalesce(sum(m.quantity_change),0) q,coalesce(sum(m.reserved_change),0) r from public.stock_movements m where m.batch_id=b.id)m
 where b.variant_id=v_variant.variant_id and (b.quantity_on_hand<>m.q or b.quantity_reserved<>m.r or b.quantity_reserved<>coalesce((select sum(a.quantity_pieces) from public.order_stock_allocations a where a.batch_id=b.id and a.allocation_status='reserved'),0))) then raise exception 'GFH_INVENTORY_INCONSISTENT' using errcode='P0001'; end if;
 select coalesce(sum(b.quantity_on_hand-b.quantity_reserved),0)::bigint into v_available from public.stock_batches b where b.variant_id=v_variant.variant_id and (b.expiration_date is null or b.expiration_date>v_today);
 if v_variant.required>v_available then raise exception 'GFH_INSUFFICIENT_STOCK' using errcode='P0001'; end if;
 end loop;
 insert into public.sales(sales_channel,customer_name,processed_by,subtotal,delivery_fee,created_at) values('walk_in',v_name,p_actor,v_total,0,v_now) returning id,sale_number into v_sale_id,v_sale_number;
 for v_line in select * from jsonb_to_recordset(v_lines) as l(selling_unit_id uuid,variant_id uuid,product_name text,brand_name text,variant_name text,size_label text,unit_name text,pieces_per_unit integer,quantity integer,unit_price numeric) order by l.variant_id,l.selling_unit_id loop
 insert into public.sale_items(sale_id,variant_id,selling_unit_id,product_name,brand_name,variant_name,size_label,unit_name,pieces_per_unit,quantity,unit_price,created_at)
 values(v_sale_id,v_line.variant_id,v_line.selling_unit_id,v_line.product_name,v_line.brand_name,v_line.variant_name,v_line.size_label,v_line.unit_name,v_line.pieces_per_unit,v_line.quantity,v_line.unit_price,v_now) returning id into v_sale_item_id;
 v_remaining:=v_line.quantity::bigint*v_line.pieces_per_unit;
 for v_batch in select b.id,b.quantity_on_hand-b.quantity_reserved available,b.purchase_unit_cost,b.purchase_pieces_per_unit from public.stock_batches b where b.variant_id=v_line.variant_id and (b.expiration_date is null or b.expiration_date>v_today) and b.quantity_on_hand>b.quantity_reserved order by b.expiration_date nulls last,b.received_at,b.id loop
 exit when v_remaining=0;
 v_take:=least(v_remaining,v_batch.available)::integer;
 update public.stock_batches set quantity_on_hand=quantity_on_hand-v_take where id=v_batch.id and quantity_on_hand-quantity_reserved>=v_take;
 if not found then raise exception 'GFH_INVENTORY_CONFLICT' using errcode='40001'; end if;
 insert into public.sale_stock_allocations(sale_item_id,batch_id,variant_id,quantity_pieces,purchase_unit_cost,purchase_pieces_per_unit,created_at) values(v_sale_item_id,v_batch.id,v_line.variant_id,v_take,v_batch.purchase_unit_cost,v_batch.purchase_pieces_per_unit,v_now) returning id into v_alloc_id;
 insert into public.stock_movements(batch_id,movement_type,quantity_change,reserved_change,remarks,performed_by,created_at,sale_stock_allocation_id) values(v_batch.id,'sale',-v_take,0,'Walk-in sale '||v_sale_number,p_actor,v_now,v_alloc_id);
 v_remaining:=v_remaining-v_take;
 end loop;
 if v_remaining<>0 then raise exception 'GFH_INVENTORY_CONFLICT' using errcode='40001'; end if;
 end loop;
 insert into public.payments(sale_id,sale_channel,payment_method,amount,payment_status,reference_number,confirmed_at,created_at)
 values(v_sale_id,'walk_in','cash',v_total,'confirmed','CASH-'||upper(gen_random_uuid()::text),v_now,v_now) returning id into v_payment_id;
 insert into gfh_private.pos_cash_receipts(sale_id,payment_id,operator_name,cash_received,change_given,created_at) values(v_sale_id,v_payment_id,p_operator_name,v_cash,v_cash-v_total,v_now);
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details,created_at) values(p_actor,'pos_sale_completed','sale',v_sale_id,'Completed cash walk-in wholesale sale',jsonb_build_object('request_id',p_request_id,'sale_number',v_sale_number,'total',v_total,'payment_id',v_payment_id,'cash_received',v_cash,'change_given',v_cash-v_total),v_now);
 v_result:=jsonb_build_object('receipt',gfh_private.pos_receipt_snapshot(v_sale_id));
 return gfh_private.admin_finish_request(p_actor,p_request_id,v_result);
end; $$;

create function gfh_private.pos_complete_sale(p_request_id uuid,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_access jsonb:=gfh_private.employee_access();
begin return gfh_private.pos_sale_core(auth.uid(),v_access->>'display_name',p_request_id,p_data); end; $$;
create function gfh_private.pos_sale_detail(p_sale_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_role text:=gfh_private.pos_employee_actor();
begin
 if not exists(select 1 from public.sales s join gfh_private.pos_cash_receipts r on r.sale_id=s.id where s.id=p_sale_id and s.sales_channel='walk_in' and (v_role='admin' or s.processed_by=auth.uid())) then raise exception 'GFH_POS_SALE_NOT_FOUND' using errcode='22023'; end if;
 return gfh_private.pos_receipt_snapshot(p_sale_id);
end; $$;

create function gfh_private.pos_sale_by_request(p_request_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb;
begin
 perform gfh_private.pos_employee_actor();
 if p_request_id is null then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 select result into v_result from gfh_private.admin_mutation_requests where actor_id=auth.uid() and request_id=p_request_id and payload->>'kind'='pos_sale';
 if v_result is null then return jsonb_build_object('found',false,'receipt',null); end if;
 return jsonb_build_object('found',true,'receipt',v_result->'receipt');
end; $$;

create function gfh_private.pos_sales_list(p_search text,p_start date,p_end date,p_limit integer,p_offset integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_role text:=gfh_private.pos_employee_actor(); v_uid uuid:=auth.uid(); v_result jsonb;
begin
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if (p_start is not null and (not isfinite(p_start) or p_start<date '1900-01-01' or p_start>date '9999-12-30')) or (p_end is not null and (not isfinite(p_end) or p_end<date '1900-01-01' or p_end>date '9999-12-30')) or (p_start is not null and p_end is not null and p_start>p_end) then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
 with filtered as(
 select s.id,s.sale_number,s.sales_channel,s.customer_name,s.processed_by,s.subtotal,s.delivery_fee,s.total,s.created_at,r.operator_name,r.cash_received,r.change_given,p.reference_number payment_reference,
 (select count(*) from public.sale_items i where i.sale_id=s.id) line_count
 from public.sales s join gfh_private.pos_cash_receipts r on r.sale_id=s.id join public.payments p on p.id=r.payment_id and p.sale_id=s.id
 where s.sales_channel='walk_in' and (v_role='admin' or s.processed_by=v_uid)
 and (p_start is null or s.created_at>=(p_start::timestamp at time zone 'Asia/Manila')) and (p_end is null or s.created_at<((p_end+1)::timestamp at time zone 'Asia/Manila'))
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',s.sale_number,s.customer_name,r.operator_name,p.reference_number)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','total_count',(select count(*) from filtered),'total_sales',(select coalesce(sum(total),0) from filtered),'limit',p_limit,'offset',p_offset,'sales',(select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $$;

create function public.admin_staff_list(p_search text default null,p_status text default 'all',p_limit integer default 25,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_staff_list(p_search,p_status,p_limit,p_offset);$$;
revoke all on function public.admin_staff_list(text,text,integer,integer),gfh_private.admin_staff_list(text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_staff_list(text,text,integer,integer),gfh_private.admin_staff_list(text,text,integer,integer) to authenticated;
create function public.admin_invite_staff(p_request_id uuid,p_id uuid,p_data jsonb) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_invite_staff(p_request_id,p_id,p_data);$$;
revoke all on function public.admin_invite_staff(uuid,uuid,jsonb),gfh_private.admin_invite_staff(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_invite_staff(uuid,uuid,jsonb),gfh_private.admin_invite_staff(uuid,uuid,jsonb) to authenticated;
create function public.admin_staff_action(p_request_id uuid,p_id uuid,p_expected_version bigint,p_action text,p_data jsonb) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_staff_action(p_request_id,p_id,p_expected_version,p_action,p_data);$$;
revoke all on function public.admin_staff_action(uuid,uuid,bigint,text,jsonb),gfh_private.admin_staff_action(uuid,uuid,bigint,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_staff_action(uuid,uuid,bigint,text,jsonb),gfh_private.admin_staff_action(uuid,uuid,bigint,text,jsonb) to authenticated;
create function public.employee_access() returns jsonb language sql security invoker set search_path='' as $$select gfh_private.employee_access();$$;
revoke all on function public.employee_access(),gfh_private.employee_access() from public,anon,authenticated,service_role;
grant execute on function public.employee_access(),gfh_private.employee_access() to authenticated;
create function public.pos_catalog(p_search text default null,p_category_id uuid default null,p_brand_id uuid default null,p_limit integer default 25,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.pos_catalog(p_search,p_category_id,p_brand_id,p_limit,p_offset);$$;
revoke all on function public.pos_catalog(text,uuid,uuid,integer,integer),gfh_private.pos_catalog(text,uuid,uuid,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.pos_catalog(text,uuid,uuid,integer,integer),gfh_private.pos_catalog(text,uuid,uuid,integer,integer) to authenticated;
create function public.pos_complete_sale(p_request_id uuid,p_data jsonb) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.pos_complete_sale(p_request_id,p_data);$$;
revoke all on function public.pos_complete_sale(uuid,jsonb),gfh_private.pos_complete_sale(uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.pos_complete_sale(uuid,jsonb),gfh_private.pos_complete_sale(uuid,jsonb) to authenticated;
create function public.pos_sale_detail(p_sale_id uuid) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.pos_sale_detail(p_sale_id);$$;
revoke all on function public.pos_sale_detail(uuid),gfh_private.pos_sale_detail(uuid) from public,anon,authenticated,service_role;
grant execute on function public.pos_sale_detail(uuid),gfh_private.pos_sale_detail(uuid) to authenticated;
create function public.pos_sale_by_request(p_request_id uuid) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.pos_sale_by_request(p_request_id);$$;
revoke all on function public.pos_sale_by_request(uuid),gfh_private.pos_sale_by_request(uuid) from public,anon,authenticated,service_role;
grant execute on function public.pos_sale_by_request(uuid),gfh_private.pos_sale_by_request(uuid) to authenticated;
create function public.pos_sales_list(p_search text default null,p_start date default null,p_end date default null,p_limit integer default 25,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.pos_sales_list(p_search,p_start,p_end,p_limit,p_offset);$$;
revoke all on function public.pos_sales_list(text,date,date,integer,integer),gfh_private.pos_sales_list(text,date,date,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.pos_sales_list(text,date,date,integer,integer),gfh_private.pos_sales_list(text,date,date,integer,integer) to authenticated;
revoke all on function gfh_private.pos_employee_actor() from public,anon,authenticated,service_role;
revoke all on function gfh_private.staff_ready(text,timestamptz) from public,anon,authenticated,service_role;
revoke all on function gfh_private.staff_row(uuid) from public,anon,authenticated,service_role;
revoke all on function gfh_private.staff_invite_core(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
revoke all on function gfh_private.staff_action_core(uuid,uuid,uuid,bigint,text,jsonb) from public,anon,authenticated,service_role;
revoke all on function gfh_private.pos_receipt_snapshot(uuid) from public,anon,authenticated,service_role;
revoke all on function gfh_private.pos_sale_core(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;