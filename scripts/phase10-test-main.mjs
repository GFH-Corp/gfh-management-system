import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Test only the main import's new transaction body. No remote client or files are written.
export async function testMain(db, sql, copy, fixture, identities) {
  await sql(fixture)
  for (const table of ['customers','employees','categories']) await copy(table)
  await sql(identities)
  await sql(`alter table auth.users add column raw_app_meta_data jsonb, add column last_sign_in_at timestamptz;
    update auth.users set banned_until=now()+interval '100 years',raw_app_meta_data=jsonb_build_object('gfh_academic_fixture',id,'gfh_academic_project','pzejcnkyoavzchvwkyig');
    delete from auth.sessions;`)
  const {rows}=await db.query('select user_id fixture,user_id destination,role expected_role from public.user_roles')
  const localFiles={
    identity_map:'fixture,destination,expected_role\n'+rows.map(r=>Object.values(r).join(',')).join('\n'),
    disk_evidence:'ref,observed_at,total_bytes,available_bytes,peak_increment_budget\npzejcnkyoavzchvwkyig,'+new Date().toISOString()+',2000000000,1500000000,500000000'
  }
  localFiles.actor_map=localFiles.identity_map
  const owner='00000000-0000-4000-8000-000000000001'
  const verifyRemoval=process.argv.includes('--test-recovery')
  const masterRelease=process.argv.includes('--master')
  const plans=['main-import']
  if(masterRelease) {
    // The catalog alignment reuses the existing banned fixture roles.
    await sql(`insert into gfh_private.staff_accounts(id,email,display_name,user_id,status,created_by,activated_at,access_since)
      select e.id,'cashier@academic.example',e.display_name,e.id,'active',a.id,now(),now()
      from employees e join employees a on a.role='admin' where e.role='cashier'`)
  } else {
    await sql("update public.user_roles set role='customer'; insert into auth.users(id,email) values ('"+owner+"','release-owner@local.example'); update public.user_roles set role='admin' where user_id='"+owner+"'")
    plans.unshift('main-employee-attribution')
  }
  if(verifyRemoval) plans.push('main-recovery')
  for (const name of plans) {
    const dir=masterRelease?'datasets/phase10-3/':'datasets/phase10/'
    const script=readFileSync(dir+name+'.sql','utf8')
    const body=script.slice(script.indexOf('begin isolation level serializable;'),script.indexOf('\\if :{?approved_action}')).replace(":'owner_profile'","'"+owner+"'")
    let pending=[]
    for (const line of body.split(/\r?\n/)) {
      if (!line.startsWith('\\copy ')) { pending.push(line); continue }
      await db.exec(pending.join('\n'))
      pending=[]
      const [,table,file]=line.match(/^\\copy (\w+) from '([^']+)' with\(format csv,header true\)$/)
      const data=localFiles[table]??readFileSync(file)
      await db.query("copy "+table+" from '/dev/blob' with(format csv,header true)",[],{blob:new Blob([data])})
    }
    await db.exec(pending.join('\n'))
    if(name==='main-employee-attribution') await sql('commit')
    if(name==='main-import') {
      assert.equal(await sql('select count(*)::int from actual_year'),3)
      if(verifyRemoval) {
        const query=script.match(/^\\copy \((select .*?)\) to '[^']+' with\(format csv,header true\)$/m)?.[1]
        assert(query,'Expected release receipt query')
        const receipt=await db.query(query)
        localFiles.evidence='relation_name,record_key,checksum\n'+receipt.rows.map(r=>Object.values(r).join(',')).join('\n')
        await sql('commit; discard temp')
      }
    }
    if(name==='main-recovery') {
      assert.equal(await sql('select count(*)::int from public.sales'),0)
      assert.equal(await sql('select count(*)::int from public.products'),0)
      assert.equal(await sql('select count(*)::int from public.categories'),7)
      await sql('commit')
    }
  }
  if(!verifyRemoval) await sql('rollback')
  assert.equal(await sql('select count(*)::int from public.sales'),0)
  console.log('Annual comparisons, catalog quarantine and inventory reconciliation passed locally.')
  console.log(verifyRemoval?'Targeted recovery passed; the seven original categories survived.':'Import rollback passed.')
}
