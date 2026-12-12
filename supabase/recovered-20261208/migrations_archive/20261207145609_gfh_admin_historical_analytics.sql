create function gfh_private.admin_sales_analytics(p_start date,p_end date,p_channel text default null)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_today date := (now() at time zone 'Asia/Manila')::date;
v_from timestamptz; v_to timestamptz; v_grain text; v_result jsonb;
begin
 perform gfh_private.require_admin();
 if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
 or p_start < date '1900-01-01' or p_end>v_today or p_end<p_start
 or p_end-p_start>3659 or (p_channel is not null and p_channel not in ('online','walk_in')) then
 raise exception 'GFH_INVALID_FILTER' using errcode='22023'; end if;
 v_from:=p_start::timestamp at time zone 'Asia/Manila';
 v_to:=(p_end+1)::timestamp at time zone 'Asia/Manila';
 v_grain:=case when p_end-p_start<=62 then 'day' when p_end-p_start<=186 then 'week' else 'month' end;
 with selected_sales as (
 select s.* from public.sales s where s.created_at>=v_from and s.created_at<v_to
 and (p_channel is null or s.sales_channel=p_channel)
 ), buckets as (
 select g::date as period_start from generate_series(date_trunc(v_grain,p_start::timestamp),date_trunc(v_grain,p_end::timestamp),
 case v_grain when 'day' then interval '1 day' when 'week' then interval '1 week' else interval '1 month' end) g
 ), daily as (
 select date_trunc(v_grain,s.created_at at time zone 'Asia/Manila')::date as period_start,
 coalesce(sum(s.subtotal) filter(where s.sales_channel='online'),0) as online,
 coalesce(sum(s.subtotal) filter(where s.sales_channel='walk_in'),0) as walk_in
 from selected_sales s group by 1
 ), ranked as (
 select i.variant_id,(array_agg(i.product_name order by s.created_at desc,i.id desc))[1] as product_name,
 (array_agg(i.brand_name order by s.created_at desc,i.id desc))[1] as brand_name,
 (array_agg(i.variant_name order by s.created_at desc,i.id desc))[1] as variant_name,
 (array_agg(i.size_label order by s.created_at desc,i.id desc))[1] as size_label,
 sum(i.line_total) as revenue,sum(i.total_pieces) as pieces
 from public.sale_items i join selected_sales s on s.id=i.sale_id group by i.variant_id
 ), payment_totals as (
 select coalesce(sum(p.amount),0) as collected from public.payments p
 where p.payment_status='confirmed' and p.confirmed_at>=v_from and p.confirmed_at<v_to
 and (p_channel is null or (p_channel='online' and p.order_id is not null)
 or (p_channel='walk_in' and p.sale_id is not null))
 )
 select jsonb_build_object(
 'start',p_start,'end',p_end,'channel',p_channel,'timezone','Asia/Manila','as_of',now(),'granularity',v_grain,
 'merchandise_sales',(select coalesce(sum(subtotal),0) from selected_sales),
 'delivery_fees',(select coalesce(sum(delivery_fee),0) from selected_sales),
 'completed_transactions',(select count(*) from selected_sales),
 'confirmed_payments',(select collected from payment_totals),
 'gross_profit',null,'gross_profit_available',false,
 'online_sales',(select coalesce(sum(subtotal),0) from selected_sales where sales_channel='online'),
 'walk_in_sales',(select coalesce(sum(subtotal),0) from selected_sales where sales_channel='walk_in'),
 'series',(select jsonb_agg(jsonb_build_object('period_start',b.period_start,'online',coalesce(d.online,0),'walk_in',coalesce(d.walk_in,0)) order by b.period_start) from buckets b left join daily d using(period_start)),
 'top_by_revenue',(select coalesce(jsonb_agg(to_jsonb(r) order by r.revenue desc,r.variant_id),'[]'::jsonb) from (select * from ranked order by revenue desc,variant_id limit 5) r),
 'top_by_pieces',(select coalesce(jsonb_agg(to_jsonb(r) order by r.pieces desc,r.variant_id),'[]'::jsonb) from (select * from ranked order by pieces desc,variant_id limit 5) r)
 ) into v_result;
 return v_result;
end; $$;

create function public.admin_sales_analytics(p_start date,p_end date,p_channel text default null)
returns jsonb language sql stable security invoker set search_path=''
as $$ select gfh_private.admin_sales_analytics(p_start,p_end,p_channel); $$;

create function gfh_private.admin_search_orders(p_search text default null,p_status text default null,p_fulfillment text default null,p_start date default null,p_end date default null,p_payment text default null,p_limit int default 25,p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_search text := nullif(btrim(p_search),''); v_result jsonb;
begin
 perform gfh_private.require_admin();
 if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset not between 0 and 1000000
 or length(coalesce(v_search,''))>100
 or (p_status is not null and p_status not in ('pending_confirmation','confirmed','preparing','ready_for_pickup','out_for_delivery','completed','delivered','cancelled'))
 or (p_fulfillment is not null and p_fulfillment not in ('pickup','delivery'))
 or (p_payment is not null and p_payment not in ('unpaid','partial','paid','refunded','review_required'))
 or (p_start is not null and (not isfinite(p_start) or p_start<date '1900-01-01'))
 or (p_end is not null and (not isfinite(p_end) or p_end>(now() at time zone 'Asia/Manila')::date))
 or (p_start is not null and p_end is not null and p_end<p_start)
 then raise exception 'GFH_INVALID_FILTER' using errcode='22023'; end if;
 with base as (
 select o.id,o.order_number,o.customer_name,o.fulfillment_method,o.payment_method,o.status,o.subtotal,o.delivery_fee,o.total,o.created_at,o.updated_at,
 coalesce(p.confirmed,0) confirmed_payment_amount,
 case when p.has_refund and coalesce(p.confirmed,0)>0 then 'review_required'
 when p.has_refund then 'refunded'
 when coalesce(p.confirmed,0)=0 then 'unpaid'
 when o.total is null or p.confirmed>o.total then 'review_required'
 when p.confirmed=o.total then 'paid' else 'partial' end as payment_state,
 (select count(*) from public.order_items i where i.order_id=o.id) line_count
 from public.orders o left join lateral (
 select sum(amount) filter(where payment_status='confirmed') confirmed,bool_or(payment_status='refunded') has_refund
 from public.payments where order_id=o.id
 ) p on true
 where (p_status is null or o.status=p_status) and (p_fulfillment is null or o.fulfillment_method=p_fulfillment)
 and (p_start is null or o.created_at>=(p_start::timestamp at time zone 'Asia/Manila'))
 and (p_end is null or o.created_at<((p_end+1)::timestamp at time zone 'Asia/Manila'))
 and (v_search is null or strpos(lower(o.order_number),lower(v_search))>0 or strpos(lower(o.customer_name),lower(v_search))>0)
 ), filtered as (select * from base where p_payment is null or payment_state=p_payment),
 page as (select * from filtered order by created_at desc,id desc limit p_limit offset p_offset)
 select jsonb_build_object('total_count',(select count(*) from filtered),'limit',p_limit,'offset',p_offset,'orders',(select coalesce(jsonb_agg(to_jsonb(page) order by created_at desc,id desc),'[]'::jsonb) from page)) into v_result;
 return v_result;
end; $$;

create function public.admin_search_orders(p_search text default null,p_status text default null,p_fulfillment text default null,p_start date default null,p_end date default null,p_payment text default null,p_limit int default 25,p_offset int default 0)
returns jsonb language sql stable security invoker set search_path=''
as $$ select gfh_private.admin_search_orders(p_search,p_status,p_fulfillment,p_start,p_end,p_payment,p_limit,p_offset); $$;

revoke all on function gfh_private.admin_sales_analytics(date,date,text), public.admin_sales_analytics(date,date,text),gfh_private.admin_search_orders(text,text,text,date,date,text,int,int),public.admin_search_orders(text,text,text,date,date,text,int,int) from public,anon,authenticated;
grant execute on function gfh_private.admin_sales_analytics(date,date,text), public.admin_sales_analytics(date,date,text),gfh_private.admin_search_orders(text,text,text,date,date,text,int,int),public.admin_search_orders(text,text,text,date,date,text,int,int) to authenticated;
notify pgrst,'reload schema';