/** Offline preparation only. Run from the repository root. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
const masterRelease = process.argv.includes('--master')
const dir = masterRelease ? 'datasets/phase10-3/' : 'datasets/phase10/'
const read = path => readFileSync(dir + path)
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
assert.equal(hash(read('manifest.json')), masterRelease?'a94f7eb5b08c16cf47f534d1ec0a3aa7027296c67b01cea36b25da0c917df77a':'2fa3762a1dbde84861b87c690b86a447830b2404d7cc1633e1201d248337bb3f')
const manifest = JSON.parse(read('manifest.json'))
for (const [name, file] of Object.entries(manifest.files)) {
  assert.equal(hash(read(name + '.csv')), file.sha256, name)
}
const base = read('staging-rehearsal.sql').toString().replaceAll('\r\n','\n')
assert.equal(hash(base), masterRelease?'0e4211815200d93a8f3fcc697f005899455656b1e6d8e1d71c4b73e922c428d7':'5bd804f2d0218ded9849942d17346e21664324ed52c7e8ab6f00118b2858ee35')
const marker = 'begin isolation level serializable;'
assert(base.includes(marker) && base.trimEnd().endsWith('rollback;'))
const guard = base.slice(0, base.indexOf(marker))
const tables = [...base.matchAll(/^with loaded as \(insert into ((?:public|gfh_private)\.\w+) /gm)].map(m=>m[1])
assert.equal(new Set(tables).size,21)
assert.equal(tables.length,21)
const key = table => table.endsWith('.pos_cash_receipts') ? 'sale_id' : 'id'
const source = table => table === 'public.orders' ? 'online_orders' : table.split('.')[1]
const signature = 'md5(to_jsonb(r)::text)'
const receipt = masterRelease ? 'phase103-commit-receipt.csv' : 'phase10-commit-receipt.csv'
const stop = message => "do $$begin raise exception '"+message+"'; end$$;"
function finish(action, evidence='') {
  return String.raw`\if :{?approved_action}
select :'approved_action'='`+action+"' as approved\n"+String.raw`\gset
\if :approved
`+evidence+'\ncommit;\n'+String.raw`\else
`+stop('Unknown approval action')+'\n'+String.raw`\endif
\else
rollback;
\endif`
}
const identityCheck = `
do $$begin
 if exists(select from identity_map m join auth.users u on u.id=m.destination
 where u.deleted_at is not null or u.is_anonymous or
 u.raw_app_meta_data->>'gfh_academic_fixture' is distinct from m.fixture::text
 or coalesce(u.banned_until,now())<=now() or exists(select from auth.sessions s where s.user_id=u.id)
 or (m.expected_role='customer' and u.email is distinct from
 (select c.email from expected_contacts c where c.id=m.fixture)))
 then raise exception 'Unapproved demo identity, customer address, ban or session state'; end if;
end$$;`
const contactTable = String.raw`create temp table expected_contacts(id uuid,first_name text,last_name text,email text,phone text,city text,street text,created_at timestamptz);
\copy expected_contacts from '${dir}customers.csv' with(format csv,header true)`
const evidenceQuery=tables.map(t=>"select '"+t+"' as relation_name,r."+key(t)+" as record_key,"+signature+" as checksum from "+t+" r join inserted_records i on i.relation_name='"+t+"' and i.record_key=r."+key(t)+"::text").join(' union all ')
const exportReceipt="\\copy ("+evidenceQuery+" order by 1,2) to '"+receipt+"' with(format csv,header true)"
const insertionPoint='create temp table baseline_records'
assert(base.includes(insertionPoint))
const load=base.replace(insertionPoint,()=>contactTable+'\n'+identityCheck+'\n'+insertionPoint)
writeFileSync(dir+'staging-import.sql',load.slice(0,load.lastIndexOf('rollback;'))+finish('commit-phase10-staging',exportReceipt)+'\n')
const recovery=[guard,marker,"set local timezone='Asia/Manila'; set local lock_timeout='5s';",
 'create temp table evidence(relation_name text,record_key uuid,checksum text not null,primary key(relation_name,record_key));',
 "\\copy evidence from '"+receipt+"' with(format csv,header true)",
 'create temp table owned(relation_name text,record_key uuid,primary key(relation_name,record_key));']
for (const table of [...tables].sort()) recovery.push('lock table '+table+' in share row exclusive mode;')
for (const table of tables) {
  const file=source(table), pk=key(table)
  const cols=read(file+'.csv').toString().split('\n')[0].trim().split(',')
  assert(cols.every(c=>/^[a-z_]+$/.test(c)) && cols.includes(pk))
  recovery.push('create temp table keys_'+file+' ('+cols.map(c=>c+' text').join(',')+');',
    "\\copy keys_"+file+" from '"+dir+file+".csv' with(format csv,header true)",
    "insert into owned select '"+table+"',"+pk+"::uuid from keys_"+file+";",
    "do $$begin if exists(select from evidence e left join "+table+" r on r."+pk+"=e.record_key where e.relation_name='"+table+"' and (r."+pk+" is null or e.checksum is distinct from "+signature+")) then raise exception 'Changed or missing imported row in "+table+"'; end if; end$$;")
}
recovery.push(`do $$begin
 if exists(select * from owned except select relation_name,record_key from evidence)
 or exists(select relation_name,record_key from evidence except select * from owned)
 then raise exception 'Receipt differs from pinned manifest keys'; end if;
 if exists(select from pg_constraint where contype='f' and confrelid in (select distinct relation_name::regclass from owned)
 and confdeltype not in ('a','r')) then raise exception 'Review dependent delete actions'; end if;
 if exists(select from public.activity_logs l join owned o on l.entity_id=o.record_key)
 then raise exception 'Subsequent activity references a generated record'; end if;
end$$;`)
for(const t of [...tables].reverse()) recovery.push("do $$declare n bigint; begin delete from "+t+" r using owned o where o.relation_name='"+t+"' and r."+key(t)+"=o.record_key; get diagnostics n=row_count; if n<>"+manifest.files[source(t)].rows+" then raise exception 'Unexpected deletion count'; end if; end$$;")
recovery.push('set constraints all immediate;',finish('remove-phase10-staging'))
writeFileSync(dir+'staging-recovery.sql',recovery.join('\n')+'\n')

