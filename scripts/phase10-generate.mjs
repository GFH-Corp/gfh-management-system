import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { APPROVED_CATEGORIES, deterministicDemoUuid } from './academic-demo-dataset.mjs'

import { loadMasterCatalog } from './phase10-master-catalog.mjs'

const dir = fileURLToPath(new URL('../datasets/phase10-3/', import.meta.url))
mkdirSync(dir, { recursive: true })
const seed = 20261212
let state = seed
function random() {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0
  return state / 4294967296
}
const int = n => Math.floor(random() * n)
const id = key => deterministicDemoUuid((/^(employees|customers)\//.test(key)?'phase10:v1:':'phase10.3:v1:') + key)
const rows = {}
function add(table, data) {
  const arr = rows[table] ??= []
  const row = { id: id(table + '/' + (arr.length + 1)), ...data }
  arr.push(row)
  return row
}
const beginning = '2024-01-01T00:00:00+08:00'
const money = cents => (cents / 100).toFixed(2)
const dayMs = 86400000
const dayString = ms => new Date(ms).toISOString().slice(0, 10)
function stamp(day, seconds) {
  return day + 'T' + new Date(seconds * 1000).toISOString().slice(11, 19) + '+08:00'
}
const master = await loadMasterCatalog()
const variants = []
const cats = APPROVED_CATEGORIES.map(c=>add('categories',{name:c.name,sort_order:c.sort_order,created_at:beginning}))
const brands = new Map()
const parents = new Map()
for(const r of master.rows) {
  if(!brands.has(r.brand)) brands.set(r.brand,add('brands',{id:id('brand/'+r.brand),name:r.brand,created_at:beginning}))
  const brand=brands.get(r.brand)
  const g=cats.findIndex(c=>c.name===r.category)
  assert(g>=0,r.category)
  if(!parents.has(r.parent_key)) parents.set(r.parent_key,add('products',{id:id('parent/'+r.parent_key),name:r.product_name,category_id:cats[g].id,brand_id:brand.id,description:'Academic demonstration. Case prices, costs and inventory are simulated.',is_active:true,created_at:beginning}))
  const product=parents.get(r.parent_key)
  assert(product.name===r.product_name && product.brand_id===brand.id && product.category_id===cats[g].id)
  const v=add('product_variants',{id:id('sku/'+r.sku),product_id:product.id,sku:r.sku,variant_name:r.product_name,size_label:r.size_label,image_path:r.image_path,is_active:true,created_at:beginning})
  const pieces=Number(r.pieces_per_case), price=r.caseCents
  const u=add('selling_units',{id:id('case/'+r.sku),variant_id:v.id,unit_name:'case',pieces_per_unit:pieces,price:money(price),is_online_enabled:true,is_active:true,created_at:beginning})
  variants.push({v,u,product,brand,pieces,price,shelfLifeDays:[180,120,210,240,540,365,365][g],lots:[]})
}
const preview={
  categories:cats.map(c=>({id:c.id,name:c.name,sortOrder:c.sort_order})),
  brands:[...brands.values()].map(b=>({id:b.id,name:b.name})),
  products:[...parents.values()].map(p=>{
    const children=variants.filter(x=>x.product.id===p.id)
    const cat=cats.find(c=>c.id===p.category_id)
    return {id:p.id,name:p.name,categoryId:cat.id,categoryName:cat.name,brandId:p.brand_id,brandName:children[0].brand.name,description:p.description,imagePath:null,
      variants:children.map(({v,u})=>({id:v.id,productId:p.id,sku:v.sku,variantName:v.variant_name,sizeLabel:v.size_label,imagePath:v.image_path,
        sellingUnits:[{id:u.id,variantId:v.id,unitName:'case',piecesPerUnit:u.pieces_per_unit,price:Number(u.price)}]}))}
  })
}
writeFileSync(dir+'/catalog-preview.json',JSON.stringify(preview)+'\n')
if (process.argv.includes('--preview-only')) process.exit(0)

const towns=['Quezon City','Pasig','Marikina','Manila','Mandaluyong']
const customers=Array.from({length:200},(_,i)=>add('customers',{first_name:['Hiraya','Amihan','Lira','Tala','Sinag'][i%5],last_name:'Academic '+String(i+1).padStart(3,'0'),email:'buyer'+(i+1)+'@academic.example',phone:'DEMO-'+String(i+1).padStart(4,'0'),city:towns[i%5],street:(i+1)+' Fictional Market Lane',created_at:beginning}))
const employees=['admin','cashier'].map(role=>add('employees',{role,display_name:'Academic '+role,created_at:beginning}))
const suppliers=Array.from({length:15},(_,i)=>add('suppliers',{name:'Academic '+towns[i%5]+' '+['Trading','Supply','Distribution'][Math.floor(i/5)],email:'supplier'+(i+1)+'@academic.example',address:'Demo Warehouse '+(i+1)+', '+towns[i%5],created_at:beginning,updated_at:beginning}))
const admin=employees[0].id, cashier=employees[1].id
const calendar=new Map()
for (const [year,on,pos] of [[2024,900,1400],[2025,1200,1800],[2026,1500,2200]]) {
  const pool=[]
  for(let t=Date.UTC(year,0,1);t<=Date.UTC(year,11,year===2026?12:31);t+=dayMs) {
    const day=dayString(t), date=new Date(t)
    calendar.set(day,[])
    const weight=4+(date.getUTCMonth()>=10?3:0)+(date.getUTCDay()===5?2:0)
    for(let i=0;i<weight;i++) pool.push(day)
  }
  for(const [online,count] of [[true,on],[false,pos]]) {
    for(let i=0;i<count;i++) {
      const day=i===0?pool[0]:i===1?pool.at(-1):pool[int(pool.length)]
      calendar.get(day).push({online,sort:random(),pending:year===2026&&online&&i===1})
    }
  }
}
let substitutions=0
function move(batch,type,physical,reserved,at,actor,links={}) {
  batch.quantity_on_hand+=physical
  batch.quantity_reserved+=reserved
  assert(batch.quantity_on_hand>=batch.quantity_reserved && batch.quantity_reserved>=0)
  add('stock_movements',{batch_id:batch.id,movement_type:type,quantity_change:physical,reserved_change:reserved,performed_by:actor,created_at:at,...links})
}
function procure(day,month) {
  for(let group=0;group<10;group++) {
    const supplier=suppliers[(month*10+group)%15]
    const at=stamp(day,18000), received=stamp(day,21600), later=stamp(day,25200)
    const po=add('purchase_orders',{purchase_order_number:'AC103-PO-'+month+'-'+group,supplier_id:supplier.id,supplier_snapshot:JSON.stringify(supplier),created_by:admin,status:'received',created_at:at,ordered_at:at,expected_delivery_date:day,updated_at:group%3===0?later:received})
    function receipt(index,time) {
      return add('purchase_receipts',{purchase_order_id:po.id,receipt_number:po.purchase_order_number+'-R'+index,received_by:admin,received_at:time})
    }
    const receipts=[receipt(1,received)]
    if(group%3===0) receipts.push(receipt(2,later))
    for(let i=group;i<variants.length;i+=10) {
      const {v,u,product,brand,pieces,price,shelfLifeDays,lots}=variants[i]
      const stock=lots.reduce((sum,b)=>sum+b.quantity_on_hand-b.quantity_reserved,0)
      const target=Math.round((13+(variants.length-i)*0.14)*(1+Math.floor(month/12)*0.23)*(day.slice(5,7)>='11'?1.25:1))
      const quantity=Math.max(2,target-Math.floor(stock/pieces)+int(5))
      const cost=money(Math.round(price/pieces*(0.65+0.025*Math.floor(month/12)+int(4)/100))*pieces)
      const item=add('purchase_order_items',{purchase_order_id:po.id,variant_id:v.id,selling_unit_id:u.id,unit_name:'case',pieces_per_unit:pieces,quantity,unit_cost:cost,product_name:product.name,brand_name:brand.name,sku:v.sku,variant_name:v.variant_name,size_label:v.size_label,created_at:at})
      for(const [j,r] of receipts.entries()) {
        const qty=receipts.length===1?quantity:j===0?Math.ceil(quantity/2):Math.floor(quantity/2)
        const b=add('stock_batches',{variant_id:v.id,batch_number:po.purchase_order_number+'-'+v.sku+'-'+j,quantity_on_hand:0,quantity_reserved:0,expiration_date:dayString(Date.parse(day)+(shelfLifeDays + i%9*7+j)*dayMs),received_at:r.received_at,created_at:r.received_at,purchase_order_item_id:item.id,purchase_receipt_id:r.id,purchase_unit_cost:cost,purchase_pieces_per_unit:pieces})
        lots.push(b)
        add('purchase_receipt_items',{receipt_id:r.id,purchase_order_id:po.id,purchase_order_item_id:item.id,batch_id:b.id,quantity:qty,unit_cost:cost,pieces_per_unit:pieces})
        move(b,'receipt',qty*pieces,0,r.received_at,admin)
        if(int(170)===0) move(b,'damaged',-1,0,stamp(day,27000),admin)
      }
      lots.sort((a,b)=>a.expiration_date.localeCompare(b.expiration_date)||a.received_at.localeCompare(b.received_at)||a.id.localeCompare(b.id))
    }
  }
}
let month=0,serial=0
for(const [day,visits] of calendar) {
  for(const v of variants) for(const b of v.lots) {
    if(b.quantity_on_hand && b.expiration_date===day) move(b,'expired',-b.quantity_on_hand,0,stamp(day,10800),admin)
  }
  if(day.endsWith('-01')) procure(day,month++)
  visits.sort((a,b)=>a.sort-b.sort)
  for(const [slot,{online,pending}] of visits.entries()) {
    serial++
    const start=28800+Math.floor(slot*42000/visits.length)
    const time=n=>stamp(day,start+n)
    const c=customers[Math.floor(random()**1.7*customers.length)]
    const name=c.first_name+' '+c.last_name
    const delivery=online && int(5)<3, cancelled=online&&!pending&&int(18)===0
    const completed=!pending&&!cancelled, method=delivery?'cash_on_delivery':'cash_on_pickup'
    const fee=delivery&&completed?(60+int(7)*10)*100:0
    const addr={recipient_name:name,phone:c.phone,street:c.street,city:c.city,province:'Metro Manila',barangay:'Demo District',zip_code:'0000'}
    const order=online?add('online_orders',{order_number:'AC103-O-'+serial,customer_id:c.id,customer_name:name,email:c.email,phone:c.phone,fulfillment_method:delivery?'delivery':'pickup',delivery_address:delivery?c.street+', '+c.city:null,delivery_address_snapshot:delivery?JSON.stringify(addr):null,payment_method:method,status:'pending_confirmation',subtotal:null,delivery_fee:delivery&&!completed?null:money(fee),notes:'Synthetic academic order',created_at:time(0),updated_at:time(0)}):null
    let step=0,link=null
    function history(status,at) {add('order_status_history',{order_id:order.id,status,created_at:at})}
    function event(action,status,payload={},customer=false) {
      step++
      const at=time(step*120)
      const e=add('order_workflow_events',{order_id:order.id,version:step,actor_id:customer?c.id:admin,actor_role:customer?'customer':'admin',request_id:id('request/'+serial+'/'+step),action,payload:JSON.stringify(payload),from_status:order.status,to_status:status,quote_expires_at:action==='quote_delivery'?new Date(Date.parse(at)+2*dayMs).toISOString():null,created_at:at})
      if(status!==order.status) history(status,at)
      order.status=status
      order.updated_at=at
      return e
    }
    const basket=[],chosen=new Set()
    const lineCount=2+int(3)
    while(basket.length<lineCount) {
      const v=variants[Math.floor(random()**1.45*variants.length)]
      if(chosen.has(v)||online&&!v.u.is_online_enabled) continue
      const qty=1+(int(5)===0?1:0)
      if(v.lots.reduce((sum,b)=>sum+b.quantity_on_hand-b.quantity_reserved,0)<qty*v.pieces) {substitutions++;continue}
      chosen.add(v)
      basket.push({v,qty})
    }
    const subtotal=basket.reduce((sum,{v,qty})=>sum+v.price*qty,0)
    if(order) {
      order.subtotal=money(subtotal)
      history(order.status,time(0))
      if(cancelled) link=event('cancel','cancelled',{reason:'Customer cancelled demonstration order'},true)
      if(completed) {
        if(delivery) {
          const quote=event('quote_delivery',order.status,{delivery_fee:Number(money(fee))})
          event('accept_delivery_quote','confirmed',{quote_id:quote.id},true)
        } else event('confirm_pickup','confirmed')
        event('start_preparing','preparing')
        if(delivery) {
          link=event('dispatch_delivery','out_for_delivery')
          event('complete_delivery','delivered',{cash_received:Number(money(subtotal+fee))})
        } else {
          event('ready_for_pickup','ready_for_pickup')
          link=event('complete_pickup','completed',{cash_received:Number(money(subtotal))})
        }
      }
    }
    const end=time(step*120)
    const sale=completed?add('sales',{sale_number:'AC103-S-'+serial,order_id:order?.id,sales_channel:online?'online':'walk_in',customer_name:online||int(4)===0?name:null,processed_by:online?admin:cashier,subtotal:money(subtotal),delivery_fee:money(fee),created_at:end}):null
    for(const {v,qty} of basket) {
      const snapshot={variant_id:v.v.id,selling_unit_id:v.u.id,product_name:v.product.name,brand_name:v.brand.name,variant_name:v.v.variant_name,size_label:v.v.size_label,unit_name:'case',pieces_per_unit:v.pieces,quantity:qty,unit_price:money(v.price)}
      const oi=online?add('order_items',{order_id:order.id,...snapshot,created_at:time(0)}):null
      const si=sale?add('sale_items',{sale_id:sale.id,order_item_id:oi?.id,...snapshot,created_at:end}):null
      let needed=qty*v.pieces
      for(const b of v.lots) {
        const used=Math.min(needed,b.quantity_on_hand-b.quantity_reserved)
        if(!used) continue
        assert(day<b.expiration_date && b.received_at<=time(0))
        if(online) {
          add('order_stock_allocations',{order_item_id:oi.id,batch_id:b.id,variant_id:v.v.id,quantity_pieces:used,allocation_status:pending?'reserved':cancelled?'released':'fulfilled',created_at:time(0)})
          move(b,'reservation',0,used,time(0),c.id)
          if(link) move(b,cancelled?'release':delivery?'dispatch':'sale',cancelled?0:-used,-used,link.created_at,link.actor_id,cancelled?{}:{order_id:order.id,workflow_event_id:link.id})
        } else {
          const a=add('sale_stock_allocations',{sale_item_id:si.id,batch_id:b.id,variant_id:v.v.id,quantity_pieces:used,purchase_unit_cost:b.purchase_unit_cost,purchase_pieces_per_unit:v.pieces,created_at:end})
          move(b,'sale',-used,0,end,cashier,{sale_stock_allocation_id:a.id})
        }
        needed-=used
        if(!needed) break
      }
      assert.equal(needed,0)
    }
    if(sale) {
      const p=add('payments',{order_id:order?.id,sale_id:online?null:sale.id,payment_method:online?method:'cash',amount:money(subtotal+fee),payment_status:'confirmed',reference_number:'AC103-P-'+serial,created_at:end,confirmed_at:end})
      if(!online) {
        const cash=Math.ceil(subtotal/10000)*10000
        ;(rows.pos_cash_receipts??=[]).push({sale_id:sale.id,payment_id:p.id,operator_name:employees[1].display_name,cash_received:money(cash),change_given:money(cash-subtotal),created_at:end})
      }
    }
  }
}
const files={}
const escape=v=>v==null?'':(/["\r\n,]/.test(String(v))?'"'+String(v).replaceAll('"','""')+'"':String(v))
for(const [table,arr] of Object.entries(rows)) {
  const cols=[...new Set(arr.flatMap(Object.keys))]
  const csv=[cols.join(','),...arr.map(row=>cols.map(k=>escape(row[k])).join(','))].join('\n')+'\n'
  writeFileSync(dir+'/'+table+'.csv',csv)
  files[table]={rows:arr.length,bytes:Buffer.byteLength(csv),sha256:createHash('sha256').update(csv).digest('hex')}
}
writeFileSync(dir+'/manifest.json',JSON.stringify({seed,namespace:'phase10.3:v1',masterSha256:master.digest,timezone:'Asia/Manila',shortageSubstitutions:substitutions,files},null,2)+'\n')
console.log(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,v.rows])))


const receiptTimes = new Map(rows.purchase_receipts.map(r => [r.id, r.received_at]))
const annual = ['table,2024,2025,2026,total']
for (const [table, records] of Object.entries(rows)) {
  const counts = [0, 0, 0]
  for (const record of records) {
    const at = record.created_at ?? record.received_at ?? receiptTimes.get(record.receipt_id)
    counts[Number(at.slice(0, 4)) - 2024]++
  }
  annual.push([table, ...counts, records.length].join(','))
}
writeFileSync(dir+'/counts-by-year.csv',annual.join('\n')+'\n')

const pricing=['sku,case_price_php,pricing_basis,simulated_piece_price_php,acquisition_cost_basis']
for(const r of master.rows) pricing.push([r.sku,money(r.caseCents),r.priceBasis,r.reference_case_price_php?'':money(r.caseCents/Number(r.pieces_per_case)),'simulated_receipt_cost'].join(','))
writeFileSync(dir+'/academic-pricing.csv',pricing.join('\n')+'\n')
