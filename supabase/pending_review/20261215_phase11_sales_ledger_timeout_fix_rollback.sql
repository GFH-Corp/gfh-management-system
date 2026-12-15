-- ============================================================================
-- GFH Corp — Phase 11 Pending Review Rollback (DO NOT APPLY WITHOUT REVIEW)
-- Purpose: Restore baseline gfh_private.report_sales_rows(...) and
--          gfh_private.admin_sales_ledger(...) definitions verbatim from
--          supabase/recovered-20261208/recovery_candidate/gfh_schema_baseline.sql.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION gfh_private.report_sales_rows(
  p_start date,
  p_end date,
  p_channel text,
  p_search text
)
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select gfh_private.report_sale_row(s.id) from public.sales s left join public.orders o on o.id=s.order_id left join gfh_private.pos_cash_receipts r on r.sale_id=s.id
where s.created_at>=(p_start::timestamp at time zone 'Asia/Manila') and s.created_at<((p_end+1)::timestamp at time zone 'Asia/Manila')
and (p_channel is null or s.sales_channel=p_channel)
and (nullif(btrim(coalesce(p_search,'')),'') is null or strpos(lower(concat_ws(' ',s.sale_number,s.customer_name,o.order_number,r.operator_name)),lower(btrim(p_search)))>0
or exists(select 1 from public.sale_items i where i.sale_id=s.id and strpos(lower(concat_ws(' ',i.product_name,i.brand_name,i.variant_name,i.size_label)),lower(btrim(p_search)))>0)
or exists(select 1 from public.payments p where ((s.sales_channel='online' and p.order_id=s.order_id) or (s.sales_channel='walk_in' and p.sale_id=s.id)) and strpos(lower(coalesce(p.reference_number,'')),lower(btrim(p_search)))>0));
$function$;

CREATE OR REPLACE FUNCTION gfh_private.admin_sales_ledger(
  p_start date,
  p_end date,
  p_channel text,
  p_search text,
  p_cost_status text,
  p_limit integer,
  p_offset integer
)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_result jsonb; v_summary jsonb;
begin
 perform gfh_private.require_admin();
 perform gfh_private.report_validate_period(p_start,p_end,p_channel);
 perform gfh_private.admin_validate_page(p_search,p_limit,p_offset);
 if p_cost_status is null or p_cost_status not in('all','known','partial','unknown','review_required') then raise exception 'GFH_INVALID_REPORT_FILTER' using errcode='22023'; end if;
 v_summary:=gfh_private.report_summarize_sales(p_start,p_end,p_channel,p_search,p_cost_status);
 select coalesce(jsonb_agg(j order by (j->>'created_at')::timestamptz desc,j->>'id' desc),'[]'::jsonb) into v_result from (
 select j from gfh_private.report_sales_rows(p_start,p_end,p_channel,p_search) j where p_cost_status='all' or j->>'cost_status'=p_cost_status order by (j->>'created_at')::timestamptz desc,j->>'id' desc limit p_limit offset p_offset) page;
 return jsonb_build_object('start',p_start,'end',p_end,'channel',p_channel,'timezone','Asia/Manila','as_of',now(),'total_count',v_summary->'transactions','limit',p_limit,'offset',p_offset,'summary',v_summary,'sales',v_result);
end; $function$;

COMMIT;
