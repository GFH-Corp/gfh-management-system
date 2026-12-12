/** Exercise the generated transaction body on an isolated PostgreSQL fixture.
 * Managed connection metadata and psql file transport are supplied by the caller.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

export async function testRehearsal(db, sql, copy, fixture, identities) {
  await sql(fixture)
  await copy('customers')
  await copy('employees')
  await sql(identities)
  await copy('categories')
  await sql(`insert into gfh_private.staff_accounts(id,email,display_name,user_id,status,created_by,activated_at,access_since)
    select e.id,'cashier@academic.example',e.display_name,e.id,'active',a.id,now(),now() from employees e join employees a on a.role='admin' where e.role='cashier';`)
  const map=await db.query("select user_id as fixture,user_id as destination,role as expected_role from public.user_roles")
  const mapping='fixture,destination,expected_role\n'+map.rows.map(r=>Object.values(r).join(',')).join('\n')+'\n'
  const script=readFileSync(process.argv.includes('--master')?'datasets/phase10-3/staging-rehearsal.sql':'datasets/phase10/staging-rehearsal.sql','utf8')
  const transaction=script.slice(script.indexOf('begin isolation level serializable;'))
  assert(transaction.trimEnd().endsWith('rollback;'))
  async function replay() {
    let pending=[]
    for(const line of transaction.split(/\r?\n/)) {
      if(!line.startsWith('\\copy ')) {pending.push(line); continue}
      await db.exec(pending.join('\n'))
      pending=[]
      const match=line.match(/^\\copy (\w+) from '([^']+)' with\(format csv,header true\)$/)
      assert(match,'Unexpected COPY instruction')
      const data=match[1]==='identity_map'?mapping:readFileSync(match[2])
      await db.query("copy "+match[1]+" from '/dev/blob' with(format csv,header true)",[],{blob:new Blob([data])})
    }
    await db.exec(pending.join('\n'))
  }
  await replay()
  assert.equal(await sql('select count(*)::int from public.sales'),0)
  assert.equal(await sql('select count(*)::int from public.products'),0)
  assert.equal(await sql('select count(*)::int from public.profiles'),202)
  assert.equal(await sql('select count(*)::int from public.categories'),7)
  await copy('brands')
  await assert.rejects(replay, error=>error.code==='23505')
  await db.exec('rollback')
  assert.equal(await sql('select count(*)::int from public.brands'),process.argv.includes('--master')?45:7)
  assert.equal(await sql('select count(*)::int from public.sales'),0)
  console.log('Duplicate-key rehearsal failed closed. All existing brands survived.')
  console.log('Local rehearsal transaction passed and rolled back. Existing fixture rows survived.')
}

