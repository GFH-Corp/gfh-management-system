
alter table public.suppliers add column row_version bigint not null default 1 check(row_version>=1);
create trigger gfh_row_version before update on public.suppliers for each row execute function gfh_private.admin_row_version();
create unique index gfh_supplier_normalized_name_uq on public.suppliers(lower(btrim(name)));

alter table public.purchase_orders add column row_version bigint not null default 1 check(row_version>=1),
 add column supplier_snapshot jsonb not null check(jsonb_typeof(supplier_snapshot)='object'),
 add column closure_reason text,
 add column closed_at timestamptz;
alter table public.purchase_orders drop constraint purchase_orders_status_check;
alter table public.purchase_orders add constraint purchase_orders_status_check check(status in ('draft','ordered','partially_received','received','cancelled','closed_partial')),
 add constraint purchase_orders_closure_check check((status in ('cancelled','closed_partial'))=(closure_reason is not null and closed_at is not null)),
 add constraint purchase_orders_ordered_at_check check((status='draft' and ordered_at is null) or (status='cancelled') or (status in ('ordered','partially_received','received','closed_partial') and ordered_at is not null));
create trigger gfh_row_version before update on public.purchase_orders for each row execute function gfh_private.admin_row_version();
create index gfh_purchase_orders_created_idx on public.purchase_orders(created_at desc,id desc);

alter table public.purchase_order_items add column selling_unit_id uuid not null,
 add column product_name text not null,
 add column brand_name text not null,
 add column sku text not null,
 add column variant_name text not null,
 add column size_label text,
 add constraint gfh_purchase_item_selling_unit_fk foreign key(selling_unit_id,variant_id) references public.selling_units(id,variant_id),
 add constraint gfh_purchase_item_order_unit_uq unique(purchase_order_id,selling_unit_id),
 add constraint gfh_purchase_item_order_uq unique(id,purchase_order_id),
 add constraint gfh_purchase_item_size_check check(total_pieces<=2147483647);

create table public.purchase_receipts (
 id uuid primary key default gen_random_uuid(),
 purchase_order_id uuid not null references public.purchase_orders(id),
 receipt_number text not null unique default ('GRN-'||upper(gen_random_uuid()::text)),
 supplier_delivery_reference text,
 notes text,
 received_by uuid not null references public.profiles(id),
 received_at timestamptz not null default clock_timestamp(),
 unique(id,purchase_order_id)
);
create index gfh_receipts_order_idx on public.purchase_receipts(purchase_order_id,received_at,id);
alter table public.purchase_receipts enable row level security;
revoke all on public.purchase_receipts from public,anon,authenticated,service_role;

alter table public.stock_batches add column purchase_receipt_id uuid references public.purchase_receipts(id),
 add column purchase_unit_cost numeric(12,2),
 add column purchase_pieces_per_unit integer,
 add constraint gfh_batch_purchase_cost_check check(
  (purchase_order_item_id is null and purchase_receipt_id is null and purchase_unit_cost is null and purchase_pieces_per_unit is null) or
  (purchase_order_item_id is not null and purchase_receipt_id is not null and purchase_unit_cost is not null and purchase_unit_cost>0 and purchase_unit_cost<>'NaN'::numeric and purchase_pieces_per_unit is not null and purchase_pieces_per_unit>1)
 ),
 add constraint gfh_batch_purchase_receipt_uq unique(id,purchase_order_item_id,purchase_receipt_id);
create index gfh_stock_batch_receipt_idx on public.stock_batches(purchase_receipt_id) where purchase_receipt_id is not null;

create table public.purchase_receipt_items (
 id uuid primary key default gen_random_uuid(),
 receipt_id uuid not null,
 purchase_order_id uuid not null,
 purchase_order_item_id uuid not null,
 batch_id uuid not null unique,
 quantity integer not null check(quantity>0),
 unit_cost numeric(12,2) not null check(unit_cost>0 and unit_cost<>'NaN'::numeric),
 pieces_per_unit integer not null check(pieces_per_unit>1),
 total_pieces bigint generated always as(quantity::bigint*pieces_per_unit) stored check(total_pieces<=2147483647),
 line_total numeric(12,2) generated always as(quantity::numeric*unit_cost) stored,
 foreign key(receipt_id,purchase_order_id) references public.purchase_receipts(id,purchase_order_id),
 foreign key(purchase_order_item_id,purchase_order_id) references public.purchase_order_items(id,purchase_order_id),
 foreign key(batch_id,purchase_order_item_id,receipt_id) references public.stock_batches(id,purchase_order_item_id,purchase_receipt_id)
);
create index gfh_receipt_items_receipt_idx on public.purchase_receipt_items(receipt_id);
create index gfh_receipt_items_purchase_item_idx on public.purchase_receipt_items(purchase_order_item_id);
create index gfh_receipt_items_order_idx on public.purchase_receipt_items(purchase_order_id);
alter table public.purchase_receipt_items enable row level security;
revoke all on public.purchase_receipt_items from public,anon,authenticated,service_role;

-- Purchased batches carry the original receipt's exact wholesale cost basis.
-- An ordinary positive count correction must not invent additional purchased goods.
create function gfh_private.protect_purchased_stock_adjustment() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.movement_type='adjustment' and new.quantity_change>0 and exists(select 1 from public.stock_batches b where b.id=new.batch_id and b.purchase_order_item_id is not null) then
 raise exception 'GFH_PURCHASE_STOCK_INCREASE_FORBIDDEN' using errcode='22023';
 end if;
 return new;
end; $$;
create trigger gfh_purchased_stock_adjustment before insert on public.stock_movements for each row execute function gfh_private.protect_purchased_stock_adjustment();

create function gfh_private.protect_purchase_batch_identity() returns trigger
language plpgsql set search_path='' as $$
begin
 if row(new.variant_id,new.batch_number,new.expiration_date,new.received_at,new.purchase_order_item_id,new.purchase_receipt_id,new.purchase_unit_cost,new.purchase_pieces_per_unit) is distinct from row(old.variant_id,old.batch_number,old.expiration_date,old.received_at,old.purchase_order_item_id,old.purchase_receipt_id,old.purchase_unit_cost,old.purchase_pieces_per_unit) then
 raise exception 'GFH_BATCH_IDENTITY_IMMUTABLE' using errcode='22023';
 end if;
 return new;
end; $$;
create trigger gfh_purchase_batch_identity before update on public.stock_batches for each row execute function gfh_private.protect_purchase_batch_identity();

create function gfh_private.purchase_date(p_data jsonb,p_key text,p_nullable boolean) returns date
language plpgsql set search_path='' as $$
declare v date;
begin
 if p_nullable and p_data->p_key='null'::jsonb then return null; end if;
 if jsonb_typeof(p_data->p_key) is distinct from 'string' or p_data->>p_key !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'GFH_INVALID_PURCHASE_DATE' using errcode='22023'; end if;
 begin v:=(p_data->>p_key)::date; exception when datetime_field_overflow or invalid_datetime_format then raise exception 'GFH_INVALID_PURCHASE_DATE' using errcode='22023'; end;
 if v<date '1900-01-01' or v>date '9999-12-30' then raise exception 'GFH_INVALID_PURCHASE_DATE' using errcode='22023'; end if;
 return v;
end; $$;

create function gfh_private.purchase_supplier_snapshot(p_supplier public.suppliers) returns jsonb
language sql set search_path='' as $$
select jsonb_build_object('id',p_supplier.id,'name',p_supplier.name,'contact_person',p_supplier.contact_person,'email',p_supplier.email,'phone',p_supplier.phone,'address',p_supplier.address)
$$;

-- Private core routines have no client EXECUTE privileges.
-- Public-facing definer wrappers derive actor identity from the verified session.
create function gfh_private.save_supplier_core(p_actor uuid,p_request_id uuid,p_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare v_old public.suppliers%rowtype; v_new public.suppliers%rowtype; v_replay jsonb; v_name text; v_contact text; v_email text; v_phone text; v_address text; v_notes text; v_active boolean;
begin
 if p_id is null or p_expected_version is null or p_expected_version<0 then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 perform gfh_private.catalog_keys(p_data,array['name','contact_person','email','phone','address','notes','is_active']);
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','supplier','id',p_id,'version',p_expected_version,'data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 v_name:=gfh_private.catalog_text(p_data,'name',180,false);
 v_contact:=gfh_private.catalog_text(p_data,'contact_person',150,true);
 v_email:=gfh_private.catalog_text(p_data,'email',254,true);
 v_phone:=gfh_private.catalog_text(p_data,'phone',50,true);
 v_address:=gfh_private.catalog_text(p_data,'address',1000,true,true);
 v_notes:=gfh_private.catalog_text(p_data,'notes',2000,true,true);
 v_active:=gfh_private.catalog_bool(p_data,'is_active');
 if v_email is not null and v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'GFH_INVALID_SUPPLIER_EMAIL' using errcode='22023'; end if;
 if v_phone is not null and (v_phone !~ '^[+0-9() .-]+$' or v_phone !~ '[0-9]') then raise exception 'GFH_INVALID_SUPPLIER_PHONE' using errcode='22023'; end if;
 select * into v_old from public.suppliers where id=p_id for update;
 if (p_expected_version=0 and found) or (p_expected_version>0 and (not found or v_old.row_version<>p_expected_version)) then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 if p_expected_version=0 then
 insert into public.suppliers(id,name,contact_person,email,phone,address,notes,is_active) values(p_id,v_name,v_contact,v_email,v_phone,v_address,v_notes,v_active) returning * into v_new;
 else
 update public.suppliers set name=v_name,contact_person=v_contact,email=v_email,phone=v_phone,address=v_address,notes=v_notes,is_active=v_active,updated_at=clock_timestamp() where id=p_id returning * into v_new;
 end if;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details) values(p_actor,case when p_expected_version=0 then 'supplier_create' else 'supplier_update' end,'supplier',p_id,'Administrator supplier change',jsonb_build_object('request_id',p_request_id,'before',case when p_expected_version=0 then null else to_jsonb(v_old) end,'after',to_jsonb(v_new)));
 return gfh_private.admin_finish_request(p_actor,p_request_id,jsonb_build_object('supplier',to_jsonb(v_new)));
exception when unique_violation then raise exception 'GFH_SUPPLIER_DUPLICATE' using errcode='22023';
end; $$;

create function gfh_private.purchase_totals(p_purchase_order_id uuid) returns jsonb
language sql stable set search_path='' as $$
 with lines as (
 select i.id,i.quantity,i.total_pieces,i.line_total,i.unit_cost,i.pieces_per_unit,coalesce(r.received_quantity,0) received_quantity,coalesce(r.received_pieces,0) received_pieces,coalesce(r.received_cost,0) received_cost
 from public.purchase_order_items i left join lateral(select sum(ri.quantity) received_quantity,sum(ri.total_pieces) received_pieces,sum(ri.line_total) received_cost from public.purchase_receipt_items ri where ri.purchase_order_item_id=i.id) r on true
 where i.purchase_order_id=p_purchase_order_id
 )
 select jsonb_build_object(
 'line_count',count(*),'ordered_units',coalesce(sum(quantity),0),'ordered_pieces',coalesce(sum(total_pieces),0),'ordered_cost',coalesce(sum(line_total),0),
 'received_units',coalesce(sum(received_quantity),0),'received_pieces',coalesce(sum(received_pieces),0),'received_cost',coalesce(sum(received_cost),0),
 'unreceived_units',coalesce(sum(quantity-received_quantity),0),'unreceived_pieces',coalesce(sum(total_pieces-received_pieces),0),'unreceived_cost',coalesce(sum(line_total-received_cost),0)
 ) from lines;
$$;

create function gfh_private.purchase_snapshot(p_purchase_order_id uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare v_result jsonb;
begin
 select jsonb_build_object(
 'order',to_jsonb(po),
 'supplier',po.supplier_snapshot,
 'supplier_current_active',s.is_active,
 'totals',gfh_private.purchase_totals(po.id),
 'items',(select coalesce(jsonb_agg(to_jsonb(i)||jsonb_build_object('received_quantity',coalesce(r.received_quantity,0),'received_pieces',coalesce(r.received_pieces,0),'received_cost',coalesce(r.received_cost,0),'remaining_quantity',i.quantity-coalesce(r.received_quantity,0),'remaining_pieces',i.total_pieces-coalesce(r.received_pieces,0),'remaining_cost',i.line_total-coalesce(r.received_cost,0),'current_active',su.is_active and v.is_active and p.is_active and c.is_active and b.is_active) order by i.created_at,i.id),'[]'::jsonb)
 from public.purchase_order_items i join public.selling_units su on su.id=i.selling_unit_id join public.product_variants v on v.id=i.variant_id join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id
 left join lateral(select sum(ri.quantity) received_quantity,sum(ri.total_pieces) received_pieces,sum(ri.line_total) received_cost from public.purchase_receipt_items ri where ri.purchase_order_item_id=i.id) r on true
 where i.purchase_order_id=po.id),
 'receipts',(select coalesce(jsonb_agg(to_jsonb(pr)||jsonb_build_object('received_by_name',nullif(btrim(concat_ws(' ',u.first_name,u.last_name)),''),
 'total_pieces',(select coalesce(sum(ri.total_pieces),0) from public.purchase_receipt_items ri where ri.receipt_id=pr.id),
 'total_cost',(select coalesce(sum(ri.line_total),0) from public.purchase_receipt_items ri where ri.receipt_id=pr.id),
 'items',(select coalesce(jsonb_agg(to_jsonb(ri)||jsonb_build_object('batch_number',sb.batch_number,'expiration_date',sb.expiration_date,'product_name',pi.product_name,'brand_name',pi.brand_name,'sku',pi.sku,'variant_name',pi.variant_name,'size_label',pi.size_label,'unit_name',pi.unit_name) order by ri.id),'[]'::jsonb) from public.purchase_receipt_items ri join public.stock_batches sb on sb.id=ri.batch_id join public.purchase_order_items pi on pi.id=ri.purchase_order_item_id where ri.receipt_id=pr.id)
 ) order by pr.received_at,pr.id),'[]'::jsonb) from public.purchase_receipts pr left join public.profiles u on u.id=pr.received_by where pr.purchase_order_id=po.id),
 'history',(select coalesce(jsonb_agg(jsonb_build_object('id',al.id,'action',al.action,'description',al.description,'details',al.details,'created_at',al.created_at,'performed_by',al.performed_by,'actor_name',nullif(btrim(concat_ws(' ',u.first_name,u.last_name)),'')) order by al.created_at,al.id),'[]'::jsonb) from public.activity_logs al left join public.profiles u on u.id=al.performed_by where al.entity_type='purchase_order' and al.entity_id=po.id),
 'allowed_actions',case po.status when 'draft' then jsonb_build_array('save_draft','mark_ordered','cancel') when 'ordered' then jsonb_build_array('receive','cancel') when 'partially_received' then jsonb_build_array('receive','close_remaining') else '[]'::jsonb end,
 'timezone','Asia/Manila','today',(now() at time zone 'Asia/Manila')::date
 ) into v_result from public.purchase_orders po join public.suppliers s on s.id=po.supplier_id where po.id=p_purchase_order_id;
 if v_result is null then raise exception 'GFH_PURCHASE_NOT_FOUND' using errcode='22023'; end if;
 return v_result;
end; $$;

create function gfh_private.lock_purchase_units(p_units uuid[]) returns void
language plpgsql set search_path='' as $$
begin
 perform s.id from public.selling_units s where s.id=any(p_units) order by s.id for share of s;
 perform v.id from public.product_variants v where v.id in(select s.variant_id from public.selling_units s where s.id=any(p_units)) order by v.id for share of v;
 perform p.id from public.products p where p.id in(select v.product_id from public.product_variants v join public.selling_units s on s.variant_id=v.id where s.id=any(p_units)) order by p.id for share of p;
 perform c.id from public.categories c where c.id in(select p.category_id from public.products p join public.product_variants v on v.product_id=p.id join public.selling_units s on s.variant_id=v.id where s.id=any(p_units)) order by c.id for share of c;
 perform b.id from public.brands b where b.id in(select p.brand_id from public.products p join public.product_variants v on v.product_id=p.id join public.selling_units s on s.variant_id=v.id where s.id=any(p_units)) order by b.id for share of b;
 if (select count(*) from public.selling_units s join public.product_variants v on v.id=s.variant_id join public.products p on p.id=v.product_id join public.categories c on c.id=p.category_id join public.brands b on b.id=p.brand_id where s.id=any(p_units) and s.is_active and v.is_active and p.is_active and c.is_active and b.is_active)<>cardinality(p_units) then raise exception 'GFH_PURCHASE_UNIT_UNAVAILABLE' using errcode='22023'; end if;
end; $$;

create function gfh_private.save_purchase_core(p_actor uuid,p_request_id uuid,p_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare v_old public.purchase_orders%rowtype; v_supplier public.suppliers%rowtype; v_supplier_id uuid; v_reference text; v_notes text; v_expected date; v_replay jsonb; v_item jsonb; v_unit uuid; v_units uuid[]:=array[]::uuid[]; v_qty integer; v_cost numeric; v_lines jsonb:='[]'::jsonb; v_total numeric:=0; v_record record; v_result jsonb;
begin
 if p_id is null or p_expected_version is null or p_expected_version<0 then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 perform gfh_private.catalog_keys(p_data,array['supplier_id','supplier_reference','expected_delivery_date','notes','items']);
 if jsonb_typeof(p_data->'items') is distinct from 'array' then raise exception 'GFH_INVALID_PURCHASE_ITEMS' using errcode='22023'; end if;
 if jsonb_array_length(p_data->'items') not between 1 and 50 then raise exception 'GFH_INVALID_PURCHASE_ITEMS' using errcode='22023'; end if;
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','purchase_save','id',p_id,'version',p_expected_version,'data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 select * into v_old from public.purchase_orders where id=p_id for update;
 if (p_expected_version=0 and found) or (p_expected_version>0 and (not found or v_old.row_version<>p_expected_version)) then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 if p_expected_version>0 and v_old.status<>'draft' then raise exception 'GFH_INVALID_PURCHASE_TRANSITION' using errcode='22023'; end if;
 v_supplier_id:=gfh_private.catalog_uuid(p_data,'supplier_id');
 v_reference:=gfh_private.catalog_text(p_data,'supplier_reference',120,true);
 v_notes:=gfh_private.catalog_text(p_data,'notes',3000,true,true);
 v_expected:=gfh_private.purchase_date(p_data,'expected_delivery_date',true);
 if v_expected is not null and v_expected<(clock_timestamp() at time zone 'Asia/Manila')::date then raise exception 'GFH_INVALID_PURCHASE_DATE' using errcode='22023'; end if;
 select * into v_supplier from public.suppliers where id=v_supplier_id for share;
 if not found or not v_supplier.is_active then raise exception 'GFH_SUPPLIER_UNAVAILABLE' using errcode='22023'; end if;
 for v_item in select value from jsonb_array_elements(p_data->'items') loop
 perform gfh_private.catalog_keys(v_item,array['selling_unit_id','quantity','unit_cost']);
 v_unit:=gfh_private.catalog_uuid(v_item,'selling_unit_id');
 v_qty:=gfh_private.catalog_integer(v_item,'quantity',1,2147483647);
 v_cost:=gfh_private.catalog_price(v_item,'unit_cost');
 if v_unit=any(v_units) then raise exception 'GFH_DUPLICATE_PURCHASE_UNIT' using errcode='22023'; end if;
 v_units:=array_append(v_units,v_unit);
 v_total:=v_total+v_qty*v_cost;
 if v_total>9999999999.99 then raise exception 'GFH_PURCHASE_AMOUNT_TOO_LARGE' using errcode='22023'; end if;
 v_lines:=v_lines||jsonb_build_array(jsonb_build_object('selling_unit_id',v_unit,'quantity',v_qty,'unit_cost',v_cost));
 end loop;
 perform gfh_private.lock_purchase_units(v_units);
 for v_record in select s.id,s.pieces_per_unit,(j->>'quantity')::integer qty from public.selling_units s join jsonb_array_elements(v_lines) j on s.id=(j->>'selling_unit_id')::uuid loop
 if v_record.qty::bigint*v_record.pieces_per_unit>2147483647 then raise exception 'GFH_STOCK_LIMIT' using errcode='22023'; end if;
 end loop;
 if p_expected_version=0 then
 insert into public.purchase_orders(id,supplier_id,supplier_reference,created_by,status,expected_delivery_date,notes,supplier_snapshot) values(p_id,v_supplier_id,v_reference,p_actor,'draft',v_expected,v_notes,gfh_private.purchase_supplier_snapshot(v_supplier));
 else
 update public.purchase_orders set supplier_id=v_supplier_id,supplier_reference=v_reference,expected_delivery_date=v_expected,notes=v_notes,supplier_snapshot=gfh_private.purchase_supplier_snapshot(v_supplier),updated_at=clock_timestamp() where id=p_id;
 -- Draft line replacement only; ordered and received lines are immutable.
 delete from public.purchase_order_items where purchase_order_id=p_id;
 end if;
 insert into public.purchase_order_items(purchase_order_id,variant_id,selling_unit_id,product_name,brand_name,sku,variant_name,size_label,unit_name,pieces_per_unit,quantity,unit_cost)
 select p_id,v.id,s.id,p.name,b.name,v.sku,v.variant_name,v.size_label,s.unit_name,s.pieces_per_unit,(j->>'quantity')::int,(j->>'unit_cost')::numeric
 from jsonb_array_elements(v_lines) j join public.selling_units s on s.id=(j->>'selling_unit_id')::uuid join public.product_variants v on v.id=s.variant_id join public.products p on p.id=v.product_id join public.brands b on b.id=p.brand_id;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details) values(p_actor,case when p_expected_version=0 then 'purchase_create_draft' else 'purchase_update_draft' end,'purchase_order',p_id,'Saved purchase order draft',jsonb_build_object('request_id',p_request_id,'from_status',case when p_expected_version=0 then null else 'draft' end,'to_status','draft','ordered_cost',v_total));
 v_result:=jsonb_build_object('purchase',gfh_private.purchase_snapshot(p_id));
 return gfh_private.admin_finish_request(p_actor,p_request_id,v_result);
exception when unique_violation then raise exception 'GFH_PURCHASE_DUPLICATE' using errcode='22023';
end; $$;

create function gfh_private.advance_purchase_core(p_actor uuid,p_request_id uuid,p_id uuid,p_expected_version bigint,p_action text,p_reason text) returns jsonb
language plpgsql set search_path='' as $$
declare v_old public.purchase_orders%rowtype; v_supplier public.suppliers%rowtype; v_replay jsonb; v_reason text; v_status text; v_units uuid[]; v_now timestamptz; v_totals jsonb; v_result jsonb;
begin
 if p_id is null or p_expected_version is null or p_expected_version<1 or p_action is null or p_action not in ('mark_ordered','cancel','close_remaining') then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 v_reason:=gfh_private.catalog_text(jsonb_build_object('reason',p_reason),'reason',500,p_action='mark_ordered');
 if p_action='mark_ordered' and p_reason is not null then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','purchase_advance','id',p_id,'version',p_expected_version,'action',p_action,'reason',v_reason));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 select * into v_old from public.purchase_orders where id=p_id for update;
 if not found then raise exception 'GFH_PURCHASE_NOT_FOUND' using errcode='22023'; end if;
 if v_old.row_version<>p_expected_version then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 v_totals:=gfh_private.purchase_totals(p_id);
 v_now:=clock_timestamp();
 if p_action='mark_ordered' then
 if v_old.status<>'draft' or (v_totals->>'line_count')::integer=0 or (v_totals->>'received_units')::bigint<>0 then raise exception 'GFH_INVALID_PURCHASE_TRANSITION' using errcode='22023'; end if;
 select * into v_supplier from public.suppliers where id=v_old.supplier_id for share;
 if not found or not v_supplier.is_active then raise exception 'GFH_SUPPLIER_UNAVAILABLE' using errcode='22023'; end if;
 select array_agg(selling_unit_id order by selling_unit_id) into v_units from public.purchase_order_items where purchase_order_id=p_id;
 perform gfh_private.lock_purchase_units(v_units);
 if v_old.expected_delivery_date is not null and v_old.expected_delivery_date<(v_now at time zone 'Asia/Manila')::date then raise exception 'GFH_INVALID_PURCHASE_DATE' using errcode='22023'; end if;
 v_status:='ordered';
 update public.purchase_orders set status=v_status,ordered_at=v_now,updated_at=v_now,supplier_snapshot=gfh_private.purchase_supplier_snapshot(v_supplier) where id=p_id;
 elsif p_action='cancel' then
 if v_old.status not in ('draft','ordered') or (v_totals->>'received_units')::bigint<>0 then raise exception 'GFH_INVALID_PURCHASE_TRANSITION' using errcode='22023'; end if;
 v_status:='cancelled';
 update public.purchase_orders set status=v_status,closure_reason=v_reason,closed_at=v_now,updated_at=v_now where id=p_id;
 else
 if v_old.status<>'partially_received' or (v_totals->>'received_units')::bigint<=0 or (v_totals->>'unreceived_units')::bigint<=0 then raise exception 'GFH_INVALID_PURCHASE_TRANSITION' using errcode='22023'; end if;
 v_status:='closed_partial';
 update public.purchase_orders set status=v_status,closure_reason=v_reason,closed_at=v_now,updated_at=v_now where id=p_id;
 end if;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details,created_at) values(p_actor,'purchase_'||p_action,'purchase_order',p_id,coalesce(v_reason,'Purchase order marked as sent to supplier'),jsonb_build_object('request_id',p_request_id,'from_status',v_old.status,'to_status',v_status,'reason',v_reason),v_now);
 v_result:=jsonb_build_object('purchase',gfh_private.purchase_snapshot(p_id));
 return gfh_private.admin_finish_request(p_actor,p_request_id,v_result);
end; $$;

create function gfh_private.receive_purchase_core(p_actor uuid,p_request_id uuid,p_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb
language plpgsql set search_path='' as $$
declare v_old public.purchase_orders%rowtype; v_replay jsonb; v_reference text; v_notes text; v_item jsonb; v_line public.purchase_order_items%rowtype; v_line_id uuid; v_batch_number text; v_exp date; v_qty integer; v_lines jsonb:='[]'::jsonb; v_now timestamptz; v_today date; v_group record; v_received bigint; v_receipt public.purchase_receipts%rowtype; v_batch uuid; v_record record; v_status text; v_totals jsonb; v_result jsonb;
begin
 if p_id is null or p_expected_version is null or p_expected_version<1 then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 perform gfh_private.catalog_keys(p_data,array['supplier_delivery_reference','notes','lines']);
 if jsonb_typeof(p_data->'lines') is distinct from 'array' then raise exception 'GFH_INVALID_RECEIPT_ITEMS' using errcode='22023'; end if;
 if jsonb_array_length(p_data->'lines') not between 1 and 100 then raise exception 'GFH_INVALID_RECEIPT_ITEMS' using errcode='22023'; end if;
 v_replay:=gfh_private.admin_begin_request(p_actor,p_request_id,jsonb_build_object('kind','purchase_receive','id',p_id,'version',p_expected_version,'data',p_data));
 if v_replay is not null then return v_replay||jsonb_build_object('replayed',true); end if;
 select * into v_old from public.purchase_orders where id=p_id for update;
 if not found then raise exception 'GFH_PURCHASE_NOT_FOUND' using errcode='22023'; end if;
 if v_old.row_version<>p_expected_version then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 if v_old.status not in ('ordered','partially_received') then raise exception 'GFH_INVALID_PURCHASE_TRANSITION' using errcode='22023'; end if;
 v_reference:=gfh_private.catalog_text(p_data,'supplier_delivery_reference',120,true);
 v_notes:=gfh_private.catalog_text(p_data,'notes',3000,true,true);
 v_now:=clock_timestamp(); v_today:=(v_now at time zone 'Asia/Manila')::date;
 for v_item in select value from jsonb_array_elements(p_data->'lines') loop
 perform gfh_private.catalog_keys(v_item,array['purchase_order_item_id','batch_number','expiration_date','quantity']);
 v_line_id:=gfh_private.catalog_uuid(v_item,'purchase_order_item_id');
 v_batch_number:=gfh_private.catalog_text(v_item,'batch_number',120,false);
 v_exp:=gfh_private.purchase_date(v_item,'expiration_date',false);
 v_qty:=gfh_private.catalog_integer(v_item,'quantity',1,2147483647);
 if v_exp<=v_today then raise exception 'GFH_INVALID_EXPIRATION_DATE' using errcode='22023'; end if;
 select * into v_line from public.purchase_order_items where id=v_line_id and purchase_order_id=p_id;
 if not found then raise exception 'GFH_PURCHASE_LINE_NOT_FOUND' using errcode='22023'; end if;
 if v_qty::bigint*v_line.pieces_per_unit>2147483647 then raise exception 'GFH_STOCK_LIMIT' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(v_lines) j where (j->>'purchase_order_item_id')::uuid=v_line_id and lower(j->>'batch_number')=lower(v_batch_number) and (j->>'expiration_date')::date=v_exp) then raise exception 'GFH_DUPLICATE_RECEIPT_LOT' using errcode='22023'; end if;
 v_lines:=v_lines||jsonb_build_array(jsonb_build_object('purchase_order_item_id',v_line_id,'variant_id',v_line.variant_id,'batch_number',v_batch_number,'expiration_date',v_exp,'quantity',v_qty,'pieces_per_unit',v_line.pieces_per_unit,'unit_cost',v_line.unit_cost));
 end loop;
 -- The purchase order lock serializes all receipts and closure operations.
 for v_group in select (j->>'purchase_order_item_id')::uuid line_id,sum((j->>'quantity')::bigint) qty from jsonb_array_elements(v_lines) j group by 1 loop
 select * into v_line from public.purchase_order_items where id=v_group.line_id and purchase_order_id=p_id;
 select coalesce(sum(quantity),0) into v_received from public.purchase_receipt_items where purchase_order_item_id=v_group.line_id;
 if v_received+v_group.qty>v_line.quantity then raise exception 'GFH_PURCHASE_OVER_RECEIPT' using errcode='22023'; end if;
 end loop;
 -- Match the existing checkout and stock adjustment variant lock order.
 perform v.id from public.product_variants v where v.id in(select (j->>'variant_id')::uuid from jsonb_array_elements(v_lines) j) order by v.id for update of v;
 v_now:=clock_timestamp(); v_today:=(v_now at time zone 'Asia/Manila')::date;
 if exists(select 1 from jsonb_array_elements(v_lines) j where (j->>'expiration_date')::date<=v_today) then raise exception 'GFH_INVALID_EXPIRATION_DATE' using errcode='22023'; end if;
 insert into public.purchase_receipts(purchase_order_id,supplier_delivery_reference,notes,received_by,received_at) values(p_id,v_reference,v_notes,p_actor,v_now) returning * into v_receipt;
 -- Each accepted lot gets a new physical batch; identical supplier lot labels in
 -- different receipts are deliberately not merged across cost bases.
 for v_record in select (j->>'purchase_order_item_id')::uuid line_id,(j->>'variant_id')::uuid variant_id,j->>'batch_number' batch_number,(j->>'expiration_date')::date expiration_date,(j->>'quantity')::integer qty,(j->>'pieces_per_unit')::integer pieces,(j->>'unit_cost')::numeric cost from jsonb_array_elements(v_lines) j order by (j->>'variant_id')::uuid,(j->>'purchase_order_item_id')::uuid,(j->>'expiration_date')::date,j->>'batch_number' loop
 insert into public.stock_batches(variant_id,batch_number,quantity_on_hand,quantity_reserved,expiration_date,received_at,created_at,purchase_order_item_id,purchase_receipt_id,purchase_unit_cost,purchase_pieces_per_unit)
 values(v_record.variant_id,v_record.batch_number,(v_record.qty::bigint*v_record.pieces)::integer,0,v_record.expiration_date,v_now,v_now,v_record.line_id,v_receipt.id,v_record.cost,v_record.pieces) returning id into v_batch;
 insert into public.purchase_receipt_items(receipt_id,purchase_order_id,purchase_order_item_id,batch_id,quantity,unit_cost,pieces_per_unit) values(v_receipt.id,p_id,v_record.line_id,v_batch,v_record.qty,v_record.cost,v_record.pieces);
 insert into public.stock_movements(batch_id,movement_type,quantity_change,reserved_change,remarks,performed_by,created_at)
 values(v_batch,'receipt',(v_record.qty::bigint*v_record.pieces)::integer,0,'Purchase receipt '||v_receipt.receipt_number||' / '||v_old.purchase_order_number,p_actor,v_now);
 end loop;
 v_totals:=gfh_private.purchase_totals(p_id);
 v_status:=case when (v_totals->>'unreceived_units')::bigint=0 then 'received' else 'partially_received' end;
 update public.purchase_orders set status=v_status,updated_at=v_now where id=p_id;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details,created_at) values(p_actor,'purchase_receive','purchase_order',p_id,'Accepted inspected supplier goods into warehouse',jsonb_build_object('request_id',p_request_id,'receipt_id',v_receipt.id,'receipt_number',v_receipt.receipt_number,'from_status',v_old.status,'to_status',v_status,'received_pieces',(select sum(total_pieces) from public.purchase_receipt_items where receipt_id=v_receipt.id),'received_cost',(select sum(line_total) from public.purchase_receipt_items where receipt_id=v_receipt.id)),v_now);
 v_result:=jsonb_build_object('receipt_id',v_receipt.id,'receipt_number',v_receipt.receipt_number,'purchase',gfh_private.purchase_snapshot(p_id));
 return gfh_private.admin_finish_request(p_actor,p_request_id,v_result);
end; $$;

create function gfh_private.admin_supplier_list(p_search text,p_status text,p_limit integer,p_offset integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in ('all','active','inactive') then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
 with filtered as(
 select s.*,(select count(*) from public.purchase_orders po where po.supplier_id=s.id) purchase_count,
 (select count(*) from public.purchase_orders po where po.supplier_id=s.id and po.status in ('ordered','partially_received')) open_purchase_count
 from public.suppliers s where (p_status='all' or (p_status='active' and s.is_active) or (p_status='inactive' and not s.is_active))
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',s.name,s.contact_person,s.email,s.phone)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by lower(name),id limit p_limit offset p_offset)
 select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'suppliers',(select coalesce(jsonb_agg(to_jsonb(page) order by lower(name),id),'[]'::jsonb) from page),'counts',jsonb_build_object('total',(select count(*) from public.suppliers),'active',(select count(*) from public.suppliers where is_active),'inactive',(select count(*) from public.suppliers where not is_active))) into v_result;
 return v_result;
end; $$;

create function gfh_private.admin_purchase_units(p_search text,p_limit integer,p_offset integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 with filtered as(
 select s.id selling_unit_id,s.variant_id,s.unit_name,s.pieces_per_unit,s.price selling_price,s.is_online_enabled,v.sku,v.variant_name,v.size_label,p.id product_id,p.name product_name,b.name brand_name,c.name category_name
 from public.selling_units s join public.product_variants v on v.id=s.variant_id join public.products p on p.id=v.product_id join public.brands b on b.id=p.brand_id join public.categories c on c.id=p.category_id
 where s.is_active and v.is_active and p.is_active and b.is_active and c.is_active
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',p.name,b.name,c.name,v.sku,v.variant_name,v.size_label,s.unit_name)),lower(btrim(p_search)))>0)
 ), page as(select * from filtered order by lower(product_name),sku,pieces_per_unit,selling_unit_id limit p_limit offset p_offset)
 select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'units',(select coalesce(jsonb_agg(to_jsonb(page) order by lower(product_name),sku,pieces_per_unit,selling_unit_id),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $$;

create function gfh_private.admin_purchase_list(p_search text,p_supplier_id uuid,p_status text,p_start date,p_end date,p_limit integer,p_offset integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb;
begin
 perform gfh_private.admin_catalog_actor();
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_status is null or p_status not in ('all','draft','ordered','partially_received','received','cancelled','closed_partial','open','overdue') or (p_start is not null and (not isfinite(p_start) or p_start<date '1900-01-01' or p_start>date '9999-12-30')) or (p_end is not null and (not isfinite(p_end) or p_end<date '1900-01-01' or p_end>date '9999-12-30')) or (p_start is not null and p_end is not null and p_start>p_end) then raise exception 'GFH_INVALID_ADMIN_FILTER' using errcode='22023'; end if;
 with filtered as(
 select po.*,po.supplier_snapshot->>'name' supplier_name,
 (po.status in ('ordered','partially_received') and po.expected_delivery_date is not null and po.expected_delivery_date<(now() at time zone 'Asia/Manila')::date) overdue
 from public.purchase_orders po where (p_supplier_id is null or po.supplier_id=p_supplier_id)
 and (p_status='all' or p_status=po.status or (p_status='open' and po.status in ('ordered','partially_received')) or (p_status='overdue' and po.status in ('ordered','partially_received') and po.expected_delivery_date<(now() at time zone 'Asia/Manila')::date))
 and (p_start is null or po.created_at>=(p_start::timestamp at time zone 'Asia/Manila')) and (p_end is null or po.created_at<((p_end+1)::timestamp at time zone 'Asia/Manila'))
 and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',po.purchase_order_number,po.supplier_snapshot->>'name',po.supplier_reference)),lower(btrim(p_search)))>0 or exists(select 1 from public.purchase_order_items i where i.purchase_order_id=po.id and strpos(lower(concat_ws(' ',i.product_name,i.brand_name,i.sku)),lower(btrim(p_search)))>0))
 ), page as(select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('timezone','Asia/Manila','total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'orders',(select coalesce(jsonb_agg(to_jsonb(page)||jsonb_build_object('totals',gfh_private.purchase_totals(page.id)) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $$;

create function gfh_private.admin_purchase_summary() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb; v_today date:=(now() at time zone 'Asia/Manila')::date;
begin
 perform gfh_private.admin_catalog_actor();
 with source as(select po.status,po.expected_delivery_date,gfh_private.purchase_totals(po.id) totals from public.purchase_orders po)
 select jsonb_build_object('timezone','Asia/Manila','as_of',clock_timestamp(),'today',v_today,
 'counts',jsonb_build_object('draft',count(*) filter(where status='draft'),'ordered',count(*) filter(where status='ordered'),'partially_received',count(*) filter(where status='partially_received'),'received',count(*) filter(where status='received'),'cancelled',count(*) filter(where status='cancelled'),'closed_partial',count(*) filter(where status='closed_partial'),'overdue',count(*) filter(where status in ('ordered','partially_received') and expected_delivery_date<v_today)),
 'open_ordered_cost',coalesce(sum((totals->>'ordered_cost')::numeric) filter(where status in ('ordered','partially_received')),0),
 'outstanding_cost',coalesce(sum((totals->>'unreceived_cost')::numeric) filter(where status in ('ordered','partially_received')),0),
 'outstanding_pieces',coalesce(sum((totals->>'unreceived_pieces')::bigint) filter(where status in ('ordered','partially_received')),0),
 'received_cost',coalesce(sum((totals->>'received_cost')::numeric),0),
 'received_pieces',coalesce(sum((totals->>'received_pieces')::bigint),0),
 'receipt_count',(select count(*) from public.purchase_receipts),
 'active_suppliers',(select count(*) from public.suppliers where is_active),
 'known_cost_on_hand_pieces',(select coalesce(sum(quantity_on_hand),0) from public.stock_batches where purchase_unit_cost is not null),
 'unknown_cost_on_hand_pieces',(select coalesce(sum(quantity_on_hand),0) from public.stock_batches where purchase_unit_cost is null),
 'known_cost_on_hand_value', (select round(coalesce(sum(quantity_on_hand::numeric*purchase_unit_cost/purchase_pieces_per_unit),0),2) from public.stock_batches where purchase_unit_cost is not null)
 ) into v_result from source;
 return v_result;
end; $$;

create function gfh_private.admin_purchase_detail(p_purchase_order_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin perform gfh_private.admin_catalog_actor(); return gfh_private.purchase_snapshot(p_purchase_order_id); end; $$;

create function gfh_private.admin_save_supplier(p_request_id uuid,p_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin return gfh_private.save_supplier_core(gfh_private.admin_catalog_actor(),p_request_id,p_id,p_expected_version,p_data); end; $$;
create function gfh_private.admin_save_purchase(p_request_id uuid,p_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin return gfh_private.save_purchase_core(gfh_private.admin_catalog_actor(),p_request_id,p_id,p_expected_version,p_data); end; $$;
create function gfh_private.admin_advance_purchase(p_request_id uuid,p_id uuid,p_expected_version bigint,p_action text,p_reason text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin return gfh_private.advance_purchase_core(gfh_private.admin_catalog_actor(),p_request_id,p_id,p_expected_version,p_action,p_reason); end; $$;
create function gfh_private.admin_receive_purchase(p_request_id uuid,p_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin return gfh_private.receive_purchase_core(gfh_private.admin_catalog_actor(),p_request_id,p_id,p_expected_version,p_data); end; $$;

create function public.admin_supplier_list(p_search text default null,p_status text default 'all',p_limit integer default 25,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_supplier_list(p_search,p_status,p_limit,p_offset);$$;
revoke all on function public.admin_supplier_list(text,text,integer,integer),gfh_private.admin_supplier_list(text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_supplier_list(text,text,integer,integer),gfh_private.admin_supplier_list(text,text,integer,integer) to authenticated;
create function public.admin_purchase_units(p_search text default null,p_limit integer default 25,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_purchase_units(p_search,p_limit,p_offset);$$;
revoke all on function public.admin_purchase_units(text,integer,integer),gfh_private.admin_purchase_units(text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_purchase_units(text,integer,integer),gfh_private.admin_purchase_units(text,integer,integer) to authenticated;
create function public.admin_purchase_list(p_search text default null,p_supplier_id uuid default null,p_status text default 'all',p_start date default null,p_end date default null,p_limit integer default 25,p_offset integer default 0) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_purchase_list(p_search,p_supplier_id,p_status,p_start,p_end,p_limit,p_offset);$$;
revoke all on function public.admin_purchase_list(text,uuid,text,date,date,integer,integer),gfh_private.admin_purchase_list(text,uuid,text,date,date,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_purchase_list(text,uuid,text,date,date,integer,integer),gfh_private.admin_purchase_list(text,uuid,text,date,date,integer,integer) to authenticated;
create function public.admin_purchase_summary() returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_purchase_summary();$$;
revoke all on function public.admin_purchase_summary(),gfh_private.admin_purchase_summary() from public,anon,authenticated,service_role;
grant execute on function public.admin_purchase_summary(),gfh_private.admin_purchase_summary() to authenticated;
create function public.admin_purchase_detail(p_purchase_order_id uuid) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_purchase_detail(p_purchase_order_id);$$;
revoke all on function public.admin_purchase_detail(uuid),gfh_private.admin_purchase_detail(uuid) from public,anon,authenticated,service_role;
grant execute on function public.admin_purchase_detail(uuid),gfh_private.admin_purchase_detail(uuid) to authenticated;
create function public.admin_save_supplier(p_request_id uuid,p_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_save_supplier(p_request_id,p_id,p_expected_version,p_data);$$;
revoke all on function public.admin_save_supplier(uuid,uuid,bigint,jsonb),gfh_private.admin_save_supplier(uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_save_supplier(uuid,uuid,bigint,jsonb),gfh_private.admin_save_supplier(uuid,uuid,bigint,jsonb) to authenticated;
create function public.admin_save_purchase(p_request_id uuid,p_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_save_purchase(p_request_id,p_id,p_expected_version,p_data);$$;
revoke all on function public.admin_save_purchase(uuid,uuid,bigint,jsonb),gfh_private.admin_save_purchase(uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_save_purchase(uuid,uuid,bigint,jsonb),gfh_private.admin_save_purchase(uuid,uuid,bigint,jsonb) to authenticated;
create function public.admin_advance_purchase(p_request_id uuid,p_id uuid,p_expected_version bigint,p_action text,p_reason text default null) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_advance_purchase(p_request_id,p_id,p_expected_version,p_action,p_reason);$$;
revoke all on function public.admin_advance_purchase(uuid,uuid,bigint,text,text),gfh_private.admin_advance_purchase(uuid,uuid,bigint,text,text) from public,anon,authenticated,service_role;
grant execute on function public.admin_advance_purchase(uuid,uuid,bigint,text,text),gfh_private.admin_advance_purchase(uuid,uuid,bigint,text,text) to authenticated;
create function public.admin_receive_purchase(p_request_id uuid,p_id uuid,p_expected_version bigint,p_data jsonb) returns jsonb language sql security invoker set search_path='' as $$select gfh_private.admin_receive_purchase(p_request_id,p_id,p_expected_version,p_data);$$;
revoke all on function public.admin_receive_purchase(uuid,uuid,bigint,jsonb),gfh_private.admin_receive_purchase(uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.admin_receive_purchase(uuid,uuid,bigint,jsonb),gfh_private.admin_receive_purchase(uuid,uuid,bigint,jsonb) to authenticated;
revoke all on function gfh_private.protect_purchased_stock_adjustment() from public,anon,authenticated,service_role;
revoke all on function gfh_private.protect_purchase_batch_identity() from public,anon,authenticated,service_role;
revoke all on function gfh_private.purchase_date(jsonb,text,boolean) from public,anon,authenticated,service_role;
revoke all on function gfh_private.purchase_supplier_snapshot(public.suppliers) from public,anon,authenticated,service_role;
revoke all on function gfh_private.save_supplier_core(uuid,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
revoke all on function gfh_private.purchase_totals(uuid) from public,anon,authenticated,service_role;
revoke all on function gfh_private.purchase_snapshot(uuid) from public,anon,authenticated,service_role;
revoke all on function gfh_private.lock_purchase_units(uuid[]) from public,anon,authenticated,service_role;
revoke all on function gfh_private.save_purchase_core(uuid,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;
revoke all on function gfh_private.advance_purchase_core(uuid,uuid,uuid,bigint,text,text) from public,anon,authenticated,service_role;
revoke all on function gfh_private.receive_purchase_core(uuid,uuid,uuid,bigint,jsonb) from public,anon,authenticated,service_role;