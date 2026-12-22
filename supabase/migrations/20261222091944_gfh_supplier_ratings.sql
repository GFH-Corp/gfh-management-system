alter table public.suppliers
  add column rating numeric check (rating between 1 and 5 and rating = round(rating, 1)),
  add column rating_is_demo boolean not null default false,
  add constraint supplier_demo_requires_rating check (not rating_is_demo or rating is not null);

-- Only seed untouched academic suppliers. Existing contacts and archived rows stay unchanged.
with samples(name, person, phone, email, address, rating) as (values
  ('Bayline Foods', 'Mara Villanueva', '+63 000 555 0101', 'orders@bayline.example', '12 Bayleaf Road, Silay City, Negros Occidental', 4.7),
  ('Clearbrook Springs', 'Paolo Ledesma', '+63 000 555 0102', 'orders@clearbrook.example', '24 Springvale Lane, Talisay City, Negros Occidental', 4.6),
  ('Cocoa Meadow', 'Bianca Javellana', '+63 000 555 0103', 'orders@cocoameadow.example', '6 Cocoa Grove, Bago City, Negros Occidental', 4.4),
  ('Crisp & Crunch', 'Nico Dela Cruz', '+63 000 555 0104', 'orders@crispcrunch.example', '18 Millstone Drive, Bacolod City, Negros Occidental', 4.8),
  ('Daily Dairy', 'Selina Ramos', '+63 000 555 0105', 'orders@dailydairy.example', '42 Meadow Park, Murcia, Negros Occidental', 4.5),
  ('Fizzworks', 'Andre Valdez', '+63 000 555 0106', 'orders@fizzworks.example', '8 Orchard Loop, Victorias City, Negros Occidental', 4.2),
  ('Freshdrop', 'Lia Montoya', '+63 000 555 0107', 'orders@freshdrop.example', '27 Rainfall Avenue, Silay City, Negros Occidental', 4.9),
  ('Golden Pantry', 'Bruno Reyes', '+63 000 555 0108', 'orders@goldenpantry.example', '5 Amber Lane, Bacolod City, Negros Occidental', 4.3),
  ('Harvest Table', 'Cara Soriano', '+63 000 555 0109', 'orders@harvesttable.example', '33 Fieldstone Road, La Carlota City, Negros Occidental', 4.6),
  ('Honey Hearth', 'Luis Mendoza', '+63 000 555 0110', 'orders@honeyhearth.example', '9 Honeycomb Street, Talisay City, Negros Occidental', 4.1),
  ('Kettle & Grain', 'Nina Perez', '+63 000 555 0111', 'orders@kettlegrain.example', '36 Granary Lane, Bago City, Negros Occidental', 4.5),
  ('Morning Brew', 'Emil Flores', '+63 000 555 0112', 'orders@morningbrew.example', '14 Roastery Row, Silay City, Negros Occidental', 4.8),
  ('Noodle Grove', 'Alma Navarro', '+63 000 555 0113', 'orders@noodlegrove.example', '7 Wheatfield Avenue, Cadiz City, Negros Occidental', 4.0),
  ('Savorfield', 'Marco Lim', '+63 000 555 0114', 'orders@savorfield.example', '22 Spice Garden Road, Manapla, Negros Occidental', 4.4),
  ('Snack Harbor', 'Tala Garcia', '+63 000 555 0115', 'orders@snackharbor.example', '11 Seabreeze Loop, Sagay City, Negros Occidental', 4.3),
  ('Sweet Corner', 'Elena Bautista', '+63 000 555 0116', 'orders@sweetcorner.example', '29 Sugarleaf Lane, Bacolod City, Negros Occidental', 4.7)
)
update public.suppliers s
set contact_person = d.person, phone = d.phone, email = d.email, address = d.address,
    rating = d.rating, rating_is_demo = true, updated_at = clock_timestamp()
from samples d
where s.name = d.name and s.is_active
  and s.notes = 'Fictional brand-matched supplier for academic simulation. No actual commercial relationship.'
  and num_nonnulls(s.contact_person, s.phone, s.email, s.address, s.rating) = 0;

-- An omitted rating preserves the current score and its source on older clients and status changes.
CREATE OR REPLACE FUNCTION gfh_private.save_supplier_core(p_actor uuid, p_request_id uuid, p_id uuid, p_expected_version bigint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_old public.suppliers%rowtype; v_new public.suppliers%rowtype; v_replay jsonb; v_name text; v_contact text; v_email text; v_phone text; v_address text; v_notes text; v_active boolean; v_rating numeric;
begin
 if p_id is null or p_expected_version is null or p_expected_version<0 then raise exception 'GFH_INVALID_ADMIN_REQUEST' using errcode='22023'; end if;
 perform gfh_private.catalog_keys(p_data - 'rating',array['name','contact_person','email','phone','address','notes','is_active']);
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
 if p_data ? 'rating' and p_data->'rating' <> 'null'::jsonb then
   if jsonb_typeof(p_data->'rating') <> 'number' then
     raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023';
   end if;
   v_rating := (p_data->>'rating')::numeric;
   if v_rating not between 1 and 5 or v_rating <> round(v_rating,1) then
     raise exception 'GFH_INVALID_ADMIN_DATA' using errcode='22023';
   end if;
 end if;
 select * into v_old from public.suppliers where id=p_id for update;
 if (p_expected_version=0 and found) or (p_expected_version>0 and (not found or v_old.row_version<>p_expected_version)) then raise exception 'GFH_ADMIN_VERSION_CHANGED' using errcode='P0001'; end if;
 if p_expected_version=0 then
 insert into public.suppliers(id,name,contact_person,email,phone,address,notes,is_active,rating) values(p_id,v_name,v_contact,v_email,v_phone,v_address,v_notes,v_active,v_rating) returning * into v_new;
 else
 update public.suppliers set name=v_name,contact_person=v_contact,email=v_email,phone=v_phone,address=v_address,notes=v_notes,is_active=v_active,
 rating=case when p_data ? 'rating' then v_rating else rating end,
 rating_is_demo=case when p_data ? 'rating' then false else rating_is_demo end,
 updated_at=clock_timestamp() where id=p_id returning * into v_new;
 end if;
 insert into public.activity_logs(performed_by,action,entity_type,entity_id,description,details) values(p_actor,case when p_expected_version=0 then 'supplier_create' else 'supplier_update' end,'supplier',p_id,'Administrator supplier change',jsonb_build_object('request_id',p_request_id,'before',case when p_expected_version=0 then null else to_jsonb(v_old) end,'after',to_jsonb(v_new)));
 return gfh_private.admin_finish_request(p_actor,p_request_id,jsonb_build_object('supplier',to_jsonb(v_new)));
exception when unique_violation then raise exception 'GFH_SUPPLIER_DUPLICATE' using errcode='22023';
end; $function$
;
