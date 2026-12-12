-- GFH Corp: customer-owned saved addresses shared by My Account and checkout.
-- The existing addresses table, RLS SELECT policy and unique default index remain.
-- All customer address writers use: authenticated customer -> own profile row
-- FOR UPDATE -> owned address rows. Checkout already locks profile before address.
-- No existing order snapshots or inventory rows are changed by this migration.

create function gfh_private.save_customer_address(
  p_address_id uuid,
  p_address jsonb,
  p_label text default 'Home',
  p_make_default boolean default false,
  p_create boolean default false
)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $function$
declare
  v_uid uuid;
  v_address jsonb;
  v_label text;
  v_existing public.addresses%rowtype;
  v_saved public.addresses%rowtype;
  v_exists boolean;
begin
  v_uid := gfh_private.checkout_customer_id();
  if p_address_id is null then
    raise exception 'GFH_INVALID_ADDRESS_ID' using errcode = '22023';
  end if;
  if p_make_default is null or p_create is null then
    raise exception 'GFH_INVALID_ADDRESS_OPTIONS' using errcode = '22023';
  end if;
  v_label := pg_catalog.btrim(p_label);
  if v_label is null or v_label = '' or pg_catalog.length(v_label) > 50
     or v_label ~ '[[:cntrl:]]' then
    raise exception 'GFH_INVALID_ADDRESS_LABEL' using errcode = '22023';
  end if;
  v_address := gfh_private.normalize_checkout_address(p_address);

  -- An existing parent row also serializes creation when this owner has no
  -- address rows yet. Never lock an address before taking this owner mutex.
  perform 1 from public.profiles p where p.id = v_uid for update;
  if not found then
    raise exception 'GFH_PROFILE_INCOMPLETE' using errcode = '22023';
  end if;

  select a.* into v_existing from public.addresses a
    where a.id = p_address_id and a.user_id = v_uid for update;
  v_exists := found;

  if p_create then
    if v_exists then
      -- The client persists a UUID for a new form before sending it. A retry
      -- with the identical normalized address/label returns the current row.
      -- It never re-applies an older default choice or overwrites later edits.
      if v_existing.label is distinct from v_label
         or pg_catalog.jsonb_build_object(
           'recipient_name', v_existing.recipient_name,
           'phone', v_existing.phone,
           'province', v_existing.province,
           'city', v_existing.city,
           'barangay', v_existing.barangay,
           'street', v_existing.street,
           'zip_code', v_existing.zip_code,
           'landmark', v_existing.landmark
         ) is distinct from v_address then
        raise exception 'GFH_ADDRESS_CONFLICT' using errcode = 'P0001';
      end if;
      return pg_catalog.to_jsonb(v_existing);
    end if;

    -- Give the same conflict response for an ID owned by another customer.
    -- Read it only for collision detection; do not lock or return that row.
    if exists (select 1 from public.addresses a where a.id = p_address_id) then
      raise exception 'GFH_ADDRESS_CONFLICT' using errcode = 'P0001';
    end if;

    if p_make_default then
      update public.addresses set is_default = false
        where user_id = v_uid and is_default;
    end if;

    insert into public.addresses (
      id, user_id, label, recipient_name, phone, province, city, barangay,
      street, zip_code, landmark, is_default
    ) values (
      p_address_id, v_uid, v_label,
      v_address->>'recipient_name', v_address->>'phone',
      v_address->>'province', v_address->>'city', v_address->>'barangay',
      v_address->>'street', v_address->>'zip_code', v_address->>'landmark',
      p_make_default
    ) returning * into v_saved;
  else
    -- An edit can never insert or recreate a deleted address.
    if not v_exists then
      raise exception 'GFH_ADDRESS_NOT_FOUND' using errcode = '22023';
    end if;
    if p_make_default then
      update public.addresses set is_default = false
        where user_id = v_uid and is_default and id <> p_address_id;
    end if;

    update public.addresses set
      label = v_label,
      recipient_name = v_address->>'recipient_name',
      phone = v_address->>'phone',
      province = v_address->>'province',
      city = v_address->>'city',
      barangay = v_address->>'barangay',
      street = v_address->>'street',
      zip_code = v_address->>'zip_code',
      landmark = v_address->>'landmark',
      is_default = case when p_make_default then true else v_existing.is_default end
    where id = p_address_id and user_id = v_uid
    returning * into v_saved;
    if not found then
      raise exception 'GFH_ADDRESS_NOT_FOUND' using errcode = '22023';
    end if;
  end if;
  return pg_catalog.to_jsonb(v_saved);
exception when unique_violation then
  -- Handles a concurrent cross-owner UUID collision without exposing row data.
  -- Reraising rolls back this call, including any previous default change.
  raise exception 'GFH_ADDRESS_CONFLICT' using errcode = 'P0001';
end;
$function$;

create function gfh_private.set_customer_default_address(p_address_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $function$
declare
  v_uid uuid;
  v_saved public.addresses%rowtype;
begin
  v_uid := gfh_private.checkout_customer_id();
  if p_address_id is null then
    raise exception 'GFH_INVALID_ADDRESS_ID' using errcode = '22023';
  end if;
  perform 1 from public.profiles p where p.id = v_uid for update;
  if not found then
    raise exception 'GFH_PROFILE_INCOMPLETE' using errcode = '22023';
  end if;

  -- Verify ownership/existence before changing the current default.
  select a.* into v_saved from public.addresses a
    where a.id = p_address_id and a.user_id = v_uid for update;
  if not found then
    raise exception 'GFH_ADDRESS_NOT_FOUND' using errcode = '22023';
  end if;
  if v_saved.is_default then
    return pg_catalog.to_jsonb(v_saved);
  end if;

  update public.addresses set is_default = false
    where user_id = v_uid and is_default and id <> p_address_id;
  update public.addresses set is_default = true
    where id = p_address_id and user_id = v_uid
    returning * into v_saved;
  if not found then
    raise exception 'GFH_ADDRESS_NOT_FOUND' using errcode = '22023';
  end if;
  return pg_catalog.to_jsonb(v_saved);
end;
$function$;

create function gfh_private.delete_customer_address(p_address_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $function$
declare
  v_uid uuid;
  v_deleted_id uuid;
begin
  v_uid := gfh_private.checkout_customer_id();
  if p_address_id is null then
    raise exception 'GFH_INVALID_ADDRESS_ID' using errcode = '22023';
  end if;
  perform 1 from public.profiles p where p.id = v_uid for update;
  if not found then
    raise exception 'GFH_PROFILE_INCOMPLETE' using errcode = '22023';
  end if;

  delete from public.addresses
    where id = p_address_id and user_id = v_uid
    returning id into v_deleted_id;
  -- Missing and foreign IDs have the same result. Deleting the default leaves
  -- no default; an explicit later customer choice sets the next one.
  return pg_catalog.jsonb_build_object(
    'address_id', p_address_id,
    'deleted', v_deleted_id is not null
  );
end;
$function$;

create function public.save_customer_address(
  p_address_id uuid,
  p_address jsonb,
  p_label text default 'Home',
  p_make_default boolean default false,
  p_create boolean default false
)
returns jsonb language sql volatile security invoker set search_path = ''
as $function$
  select gfh_private.save_customer_address(
    p_address_id, p_address, p_label, p_make_default, p_create
  );
$function$;

create function public.set_customer_default_address(p_address_id uuid)
returns jsonb language sql volatile security invoker set search_path = ''
as $function$
  select gfh_private.set_customer_default_address(p_address_id);
$function$;

create function public.delete_customer_address(p_address_id uuid)
returns jsonb language sql volatile security invoker set search_path = ''
as $function$
  select gfh_private.delete_customer_address(p_address_id);
$function$;

-- Browser writes must follow the shared ownership, validation and lock rules.
-- Keep the existing authenticated SELECT grant and ownership RLS policy.
revoke insert, update, delete, truncate on table public.addresses
  from public, anon, authenticated;

-- Table-level revocation does not remove independent column-level grants.
-- Revoke INSERT/UPDATE for every existing column without assuming grant state.
do $revoke_columns$
declare v_columns text;
begin
  select pg_catalog.string_agg(pg_catalog.quote_ident(a.attname), ', ' order by a.attnum)
    into v_columns
    from pg_catalog.pg_attribute a
    where a.attrelid = 'public.addresses'::pg_catalog.regclass
      and a.attnum > 0 and not a.attisdropped;
  if v_columns is not null then
    execute pg_catalog.format(
      'revoke insert (%1$s), update (%1$s) on table public.addresses from public, anon, authenticated',
      v_columns
    );
  end if;
end;
$revoke_columns$;

revoke all on function gfh_private.save_customer_address(uuid,jsonb,text,boolean,boolean) from public,anon,authenticated;
revoke all on function gfh_private.set_customer_default_address(uuid) from public,anon,authenticated;
revoke all on function gfh_private.delete_customer_address(uuid) from public,anon,authenticated;
revoke all on function public.save_customer_address(uuid,jsonb,text,boolean,boolean) from public,anon,authenticated;
revoke all on function public.set_customer_default_address(uuid) from public,anon,authenticated;
revoke all on function public.delete_customer_address(uuid) from public,anon,authenticated;

grant execute on function gfh_private.save_customer_address(uuid,jsonb,text,boolean,boolean) to authenticated;
grant execute on function gfh_private.set_customer_default_address(uuid) to authenticated;
grant execute on function gfh_private.delete_customer_address(uuid) to authenticated;
grant execute on function public.save_customer_address(uuid,jsonb,text,boolean,boolean) to authenticated;
grant execute on function public.set_customer_default_address(uuid) to authenticated;
grant execute on function public.delete_customer_address(uuid) to authenticated;

comment on function public.save_customer_address(uuid,jsonb,text,boolean,boolean) is
  'Customer address create/edit with server validation and atomic optional default selection. Create needs a stable caller UUID; identical retries return the current row without overwriting later changes or resetting its default flag. Deleted/superseded create intents must not be automatically replayed: recreate-after-delete is not promised.';
comment on function public.set_customer_default_address(uuid) is
  'Atomically make an owned saved address default. Unknown and foreign targets cannot clear the current default.';
comment on function public.delete_customer_address(uuid) is
  'Delete only an owned saved address. Missing/foreign IDs return deleted=false. Existing order address snapshots are unchanged; deleting the default does not select a replacement.';

notify pgrst, 'reload schema';
