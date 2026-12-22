import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('archive filters apply before pagination and preserve physical stock alerts', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
create schema gfh_private;
create function gfh_private.admin_catalog_actor() returns uuid language sql as $$select gen_random_uuid()$$;
create function gfh_private.admin_validate_page(text,int,int) returns boolean language sql as $$select true$$;
create table categories(id uuid default gen_random_uuid(),name text,sort_order int default 1,is_active boolean,created_at timestamptz default now(),row_version int default 1);
create table brands(like categories including defaults);
create table products(like categories including defaults,brand_id uuid,category_id uuid,image_path text);
create table product_variants(like categories including defaults, product_id uuid,sku text,variant_name text,size_label text,image_path text);
create table selling_units(variant_id uuid,is_active boolean,unit_name text,is_online_enabled boolean,pieces_per_unit int);
create table stock_batches(id uuid default gen_random_uuid(),variant_id uuid,batch_number text,quantity_on_hand int,quantity_reserved int,expiration_date date);
create table order_stock_allocations(batch_id uuid,variant_id uuid,allocation_status text,quantity_pieces int);
insert into categories(name,is_active) values ('Food',true),('Old category',false);
insert into brands(name,is_active) values ('River',true),('Old brand',false);
insert into products(name,brand_id,category_id,is_active)
select 'Item '||i,b.id,c.id,i%2=1 from generate_series(1,54) i join brands b on b.is_active=(i<>3) join categories c on c.is_active=(i<>5);
insert into product_variants(variant_name,product_id,sku,is_active) select 'Fresh',id,'SKU-'||name,true from products;
insert into product_variants(variant_name,product_id,sku,is_active) select 'Legacy',id,'OLD-ABC',false from products where name='Item 1';
insert into selling_units select id,true,'case',sku<>'SKU-Item 1',12 from product_variants;
insert into selling_units select id,false,'case',true,24 from product_variants where sku='SKU-Item 1';
insert into stock_batches(variant_id,batch_number,quantity_on_hand,quantity_reserved,expiration_date) select id,'batch',60,0,current_date-2 from product_variants where sku='SKU-Item 2';
`)
  const sql = await readFile(new URL('../supabase/migrations/20261222075255_gfh_active_admin_lists.sql', import.meta.url), 'utf8')
  await db.exec(sql)

  async function read(statement, params = []) {
    const result = await db.query(statement, params)
    return result.rows[0].data
  }
  const inventory = (status, limit = 100, offset = 0) => read(
    'select gfh_private.admin_inventory_list(null,null,$1,$2,$3) as data',
    [status, limit, offset]
  )
  const catalog = (status, search = null) => read(
    'select gfh_private.admin_catalog_list($1,null,null,$2,100,0) as data',
    [search, status]
  )
  const { counts } = await read('select gfh_private.admin_catalog_options() as data')
  assert.equal(counts.active_products, 25)
  assert.equal(counts.active_variants, 25)
  assert.equal(counts.active_selling_units, 25)
  assert.equal((await catalog('offline')).total_count, 1)
  assert.equal((await catalog('online')).total_count, 24)
  assert.equal((await catalog('active', 'OLD-ABC')).total_count, 0)
  assert.equal((await catalog('all', 'OLD-ABC')).total_count, 1)
  const active = await inventory('active')
  assert.equal(active.total_count, 25)
  assert.ok(active.variants.every(row => row.effective_active))
  assert.equal((await inventory('inactive')).total_count, 30)
  assert.equal((await inventory('all')).total_count, 55)
  const pages = await Promise.all([0, 10, 20].map(n => inventory('active', 10, n)))
  assert.deepEqual(pages.flatMap(page => page.variants), active.variants)
  const expired = await inventory('expired')
  assert.equal(expired.total_count, 1)
  assert.equal(expired.variants[0].effective_active, false)
  await assert.rejects(inventory('invalid'), /INVALID_ADMIN_FILTER/)
})
