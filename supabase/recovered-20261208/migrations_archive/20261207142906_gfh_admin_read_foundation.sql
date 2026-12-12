create function gfh_private.require_admin()
returns uuid language plpgsql stable security definer set search_path = ''
as $$
declare v_uid uuid := auth.uid();
begin
  if pg_catalog.current_setting('role', true) is distinct from 'authenticated' or v_uid is null then
    raise exception 'GFH_AUTH_REQUIRED' using errcode='42501';
  end if;
  if not exists(select 1 from auth.users u join public.user_roles r on r.user_id=u.id
    where u.id=v_uid and r.role='admin' and u.email_confirmed_at is not null
    and nullif(btrim(u.email),'') is not null and not u.is_anonymous and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=now())) then
    raise exception 'GFH_ADMIN_REQUIRED' using errcode='42501';
  end if;
  return v_uid;
end; $$;

create function gfh_private.admin_dashboard()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_today date := (now() at time zone 'Asia/Manila')::date;
v_month date := date_trunc('month',v_today::timestamp)::date;
v_result jsonb;
begin
  perform gfh_private.require_admin();
  with days as (select v_today-i as d from generate_series(0,6) i),
  sales_daily as (
    select (s.created_at at time zone 'Asia/Manila')::date as d,
      coalesce(sum(s.subtotal) filter(where s.sales_channel='online'),0) online,
      coalesce(sum(s.subtotal) filter(where s.sales_channel='walk_in'),0) walk_in
    from public.sales s where s.created_at >= ((v_today-6)::timestamp at time zone 'Asia/Manila')
      and s.created_at < ((v_today+1)::timestamp at time zone 'Asia/Manila') group by 1
  ), units as (
    select s.variant_id,min(s.pieces_per_unit) smallest
    from public.selling_units s where s.is_active group by s.variant_id
  ), availability as (
    select v.id,p.name as product_name,v.variant_name,v.size_label,u.smallest,
      coalesce(sum(b.quantity_on_hand-b.quantity_reserved) filter(where b.expiration_date is null or b.expiration_date>v_today),0)::bigint available
    from public.product_variants v join units u on u.variant_id=v.id
      join public.products p on p.id=v.product_id
      join public.categories c on c.id=p.category_id join public.brands br on br.id=p.brand_id
      left join public.stock_batches b on b.variant_id=v.id
    where v.is_active and p.is_active and c.is_active and br.is_active
    group by v.id,p.name,v.variant_name,v.size_label,u.smallest
  ), stats as (
    select count(*) filter(where available<smallest) out_of_stock,
      count(*) filter(where available>=smallest and available/smallest<=5) low_stock
    from availability
  )
  select jsonb_build_object(
    'timezone','Asia/Manila','as_of',now(),'today',v_today,'month_start',v_month,
    'orders',jsonb_build_object(
      'pending',(select count(*) from public.orders where status='pending_confirmation'),
      'awaiting_fulfillment',(select count(*) from public.orders where status in ('confirmed','preparing','ready_for_pickup','out_for_delivery')),
      'completed',(select count(*) from public.orders where status in ('completed','delivered')),
      'cancelled',(select count(*) from public.orders where status='cancelled')),
    'sales',jsonb_build_object(
      'today_merchandise',(select coalesce(sum(subtotal),0) from public.sales where created_at>= (v_today::timestamp at time zone 'Asia/Manila') and created_at<((v_today+1)::timestamp at time zone 'Asia/Manila')),
      'month_merchandise',(select coalesce(sum(subtotal),0) from public.sales where created_at>= (v_month::timestamp at time zone 'Asia/Manila') and created_at<((v_today+1)::timestamp at time zone 'Asia/Manila')),
      'today_delivery_fees',(select coalesce(sum(delivery_fee),0) from public.sales where created_at>= (v_today::timestamp at time zone 'Asia/Manila') and created_at<((v_today+1)::timestamp at time zone 'Asia/Manila')),
      'month_delivery_fees',(select coalesce(sum(delivery_fee),0) from public.sales where created_at>= (v_month::timestamp at time zone 'Asia/Manila') and created_at<((v_today+1)::timestamp at time zone 'Asia/Manila')),
      'today_confirmed_payments',(select coalesce(sum(amount),0) from public.payments where payment_status='confirmed' and confirmed_at>= (v_today::timestamp at time zone 'Asia/Manila') and confirmed_at<((v_today+1)::timestamp at time zone 'Asia/Manila')),
      'month_confirmed_payments',(select coalesce(sum(amount),0) from public.payments where payment_status='confirmed' and confirmed_at>= (v_month::timestamp at time zone 'Asia/Manila') and confirmed_at<((v_today+1)::timestamp at time zone 'Asia/Manila'))),
    'customers',(select count(*) from public.user_roles where role='customer'),
    'stock',jsonb_build_object(
      'on_hand',(select coalesce(sum(quantity_on_hand),0) from public.stock_batches),
      'reserved',(select coalesce(sum(quantity_reserved),0) from public.stock_batches),
      'available_unexpired',(select coalesce(sum(quantity_on_hand-quantity_reserved),0) from public.stock_batches where expiration_date is null or expiration_date>v_today),
      'expired_on_hand',(select coalesce(sum(quantity_on_hand),0) from public.stock_batches where expiration_date<=v_today),
      'expiring_batches_30d',(select count(*) from public.stock_batches where quantity_on_hand>0 and expiration_date>v_today and expiration_date<=v_today+30),
      'low_stock_variants',(select low_stock from stats),'out_of_stock_variants',(select out_of_stock from stats),
      'low_stock_rule','1 to 5 smallest active wholesale units; out of stock means fewer pieces than one such unit'),
    'sales_7_days',(select jsonb_agg(jsonb_build_object('date',days.d,'online',coalesce(sd.online,0),'walk_in',coalesce(sd.walk_in,0)) order by days.d) from days left join sales_daily sd on sd.d=days.d),
    'stock_alerts',(select coalesce(jsonb_agg(to_jsonb(a) order by a.available_pieces,a.variant_id),'[]'::jsonb) from (select id as variant_id,product_name,variant_name,size_label,smallest as smallest_unit_pieces,available as available_pieces,case when available<smallest then 'out_of_stock' else 'low_stock' end as alert from availability where available/smallest<=5 order by available,id limit 12) a),
    'recent_orders',(select coalesce(jsonb_agg(to_jsonb(o) order by o.created_at desc,o.id desc),'[]'::jsonb) from (select id,order_number,fulfillment_method,status,subtotal,total,created_at from public.orders order by created_at desc,id desc limit 8) o)
  ) into v_result;
  return v_result;
end; $$;

create function gfh_private.admin_list_orders(p_search text default null,p_status text default null,p_fulfillment text default null,p_limit integer default 25,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_search text := nullif(btrim(p_search),''); v_result jsonb;
begin
  perform gfh_private.require_admin();
  if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 1000000
    or length(coalesce(v_search,''))>100
    or (p_status is not null and p_status not in ('pending_confirmation','confirmed','preparing','ready_for_pickup','out_for_delivery','completed','delivered','cancelled'))
    or (p_fulfillment is not null and p_fulfillment not in ('pickup','delivery')) then
    raise exception 'GFH_INVALID_FILTER' using errcode='22023';
  end if;
  with filtered as (
    select o.id,o.order_number,o.customer_name,o.fulfillment_method,o.payment_method,o.status,o.subtotal,o.delivery_fee,o.total,o.created_at,o.updated_at,
      (select coalesce(sum(p.amount),0) from public.payments p where p.order_id=o.id and p.payment_status='confirmed') confirmed_payment_amount,
      (select count(*) from public.order_items i where i.order_id=o.id) line_count
    from public.orders o
    where (p_status is null or o.status=p_status) and (p_fulfillment is null or o.fulfillment_method=p_fulfillment)
      and (v_search is null or strpos(lower(o.order_number),lower(v_search))>0 or strpos(lower(o.customer_name),lower(v_search))>0)
  ), page as (select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
  select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'orders',(select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
  return v_result;
end; $$;

create function gfh_private.admin_get_order(p_order_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_result jsonb;
begin
  perform gfh_private.require_admin();
  select jsonb_build_object('order',to_jsonb(o),
    'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.id) from public.order_items i where i.order_id=o.id),'[]'::jsonb),
    'status_history',coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at,h.id) from public.order_status_history h where h.order_id=o.id),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'payment_method',p.payment_method,'amount',p.amount,'payment_status',p.payment_status,'reference_number',p.reference_number,'confirmed_at',p.confirmed_at,'created_at',p.created_at) order by p.created_at,p.id) from public.payments p where p.order_id=o.id),'[]'::jsonb),
    'sale',(select jsonb_build_object('id',s.id,'sale_number',s.sale_number,'subtotal',s.subtotal,'delivery_fee',s.delivery_fee,'total',s.total,'created_at',s.created_at) from public.sales s where s.order_id=o.id),
    'allocations',coalesce((select jsonb_agg(jsonb_build_object('order_item_id',a.order_item_id,'batch_number',b.batch_number,'expiration_date',b.expiration_date,'quantity_pieces',a.quantity_pieces,'allocation_status',a.allocation_status) order by a.order_item_id,b.expiration_date nulls last,b.id) from public.order_stock_allocations a join public.order_items i on i.id=a.order_item_id join public.stock_batches b on b.id=a.batch_id where i.order_id=o.id),'[]'::jsonb)
  ) into v_result from public.orders o where o.id=p_order_id;
  if v_result is null then raise exception 'GFH_ORDER_NOT_FOUND' using errcode='22023'; end if;
  return v_result;
end; $$;

create function public.admin_dashboard() returns jsonb language sql stable security invoker set search_path='' as $$ select gfh_private.admin_dashboard(); $$;
create function public.admin_list_orders(p_search text default null,p_status text default null,p_fulfillment text default null,p_limit integer default 25,p_offset integer default 0) returns jsonb language sql stable security invoker set search_path='' as $$ select gfh_private.admin_list_orders(p_search,p_status,p_fulfillment,p_limit,p_offset); $$;
create function public.admin_get_order(p_order_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$ select gfh_private.admin_get_order(p_order_id); $$;
revoke all on function gfh_private.require_admin() from public,anon,authenticated;
revoke all on function gfh_private.admin_dashboard(),gfh_private.admin_list_orders(text,text,text,integer,integer),gfh_private.admin_get_order(uuid),public.admin_dashboard(),public.admin_list_orders(text,text,text,integer,integer),public.admin_get_order(uuid) from public,anon,authenticated;
grant execute on function gfh_private.admin_dashboard(),gfh_private.admin_list_orders(text,text,text,integer,integer),gfh_private.admin_get_order(uuid),public.admin_dashboard(),public.admin_list_orders(text,text,text,integer,integer),public.admin_get_order(uuid) to authenticated;
notify pgrst,'reload schema';