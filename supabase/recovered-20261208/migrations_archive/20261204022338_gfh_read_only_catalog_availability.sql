create schema gfh_private;
revoke all on schema gfh_private from public, anon, authenticated;
grant usage on schema gfh_private to anon, authenticated;

create function gfh_private.catalog_availability()
returns table (variant_id uuid, available_pieces bigint)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not coalesce(
    pg_catalog.current_setting('role', true) = 'anon'
    or (pg_catalog.current_setting('role', true) = 'authenticated' and auth.uid() is not null),
    false
  ) then
    raise exception 'Unauthorized availability request' using errcode = '42501';
  end if;
  return query
  select v.id, coalesce(sum(b.quantity_on_hand - b.quantity_reserved),0)::bigint
  from public.product_variants v
  join public.products p on p.id=v.product_id and p.is_active
  join public.categories c on c.id=p.category_id and c.is_active
  join public.brands br on br.id=p.brand_id and br.is_active
  left join public.stock_batches b on b.variant_id=v.id
    and (b.expiration_date is null or b.expiration_date > (pg_catalog.now() at time zone 'Asia/Manila')::date)
  where v.is_active
    and exists(select 1 from public.selling_units s where s.variant_id=v.id and s.is_active and s.is_online_enabled and s.unit_name in ('pack','box','case') and s.pieces_per_unit>1)
  group by v.id;
end;
$$;
revoke all on function gfh_private.catalog_availability() from public, anon, authenticated;
grant execute on function gfh_private.catalog_availability() to anon, authenticated;

create function public.get_catalog_availability()
returns table (variant_id uuid, available_pieces bigint)
language sql stable security invoker set search_path = ''
as $$ select a.variant_id,a.available_pieces from gfh_private.catalog_availability() a; $$;
revoke all on function public.get_catalog_availability() from public, anon, authenticated;
grant execute on function public.get_catalog_availability() to anon, authenticated;
comment on function public.get_catalog_availability() is 'Read-only availability of active online wholesale variants; excludes reservations and lots expiring today or earlier in Asia/Manila. Not an inventory reservation or guarantee of purchase.';