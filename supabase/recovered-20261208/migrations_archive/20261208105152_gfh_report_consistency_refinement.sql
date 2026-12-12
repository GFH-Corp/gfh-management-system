
-- This existing input-only validator has no side effects or database reads.
alter function gfh_private.admin_validate_page(text,integer,integer) immutable;

-- Historical COGS validation must not depend on unrelated current reservations.
-- Separate allocation/financial review flags rather than calling every issue
-- a payment problem.
do $patch$
declare d text;
begin
 d:=pg_get_functiondef('gfh_private.report_sale_row(uuid)'::regprocedure);
 if strpos(d,' or not gfh_private.order_allocations_valid(s.order_id,''fulfilled'')')=0 or strpos(d,'v_review boolean;')=0 or strpos(d,'''payment_review_required'',v_review')=0 then raise exception 'Unexpected report definition'; end if;
 d:=replace(d,'v_review boolean;','v_review boolean; v_financial_review boolean; v_allocation_review boolean;');
 d:=replace(d,'v_review:=not v_alloc_valid or v_lines=0 or v_pieces<=0 or v_line_total<>s.subtotal or v_payment_count<>1 or not v_payment_valid or v_paid<>s.total;','v_allocation_review:=not v_alloc_valid or v_lines=0 or v_pieces<=0 or v_line_total<>s.subtotal; v_financial_review:=v_payment_count<>1 or not v_payment_valid or v_paid<>s.total;');
 d:=replace(d,'v_review:=v_review or gfh_private.order_financial_review_required(s.order_id) or not gfh_private.order_allocations_valid(s.order_id,''fulfilled'');','v_financial_review:=v_financial_review or gfh_private.order_financial_review_required(s.order_id);');
 d:=replace(d,'v_review:=v_review or not exists(select 1 from gfh_private.pos_cash_receipts','v_financial_review:=v_financial_review or not exists(select 1 from gfh_private.pos_cash_receipts');
 d:=replace(d,'v_status:=case when v_review','v_review:=v_allocation_review or v_financial_review; v_status:=case when v_review');
 d:=replace(d,'''payment_review_required'',v_review','''review_required'',v_review,''financial_review_required'',v_financial_review,''allocation_review_required'',v_allocation_review');
 execute d;
end; $patch$;
revoke all on function gfh_private.report_sale_row(uuid) from public,anon,authenticated,service_role;
