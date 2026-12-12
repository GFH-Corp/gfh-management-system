/** Production-only administrative utility. Never import into the frontend. */
import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
const ref = 'pzejcnkyoavzchvwkyig'
const url = 'https://'+ref+'.supabase.co'
const journal='phase10-main-identities.csv'
const approved=process.argv.slice(2).join(' ')
assert.equal(approved,'--approved-create-banned '+ref,'Explicit production provisioning approval required')
const manifestBytes=readFileSync('datasets/phase10/manifest.json')
const hash=b=>createHash('sha256').update(b).digest('hex')
assert.equal(hash(manifestBytes),'2fa3762a1dbde84861b87c690b86a447830b2404d7cc1633e1201d248337bb3f')
const manifest=JSON.parse(manifestBytes)
function records(name) {
  const csv=readFileSync('datasets/phase10/'+name+'.csv')
  assert.equal(hash(csv),manifest.files[name].sha256)
  return csv.toString().trimEnd().split(/\r?\n/).slice(1).map(s=>s.split(','))
}
const people=records('customers').map(([fixture,first,last,email,phone])=>({fixture,first,last,email,phone,role:'customer'}))
for(const [fixture,role] of records('employees')) people.push({fixture,role:role==='cashier'?'staff':'admin',first:'Academic',last:role,email:role+'@academic.example'})
assert.equal(new Set(people.map(p=>p.email)).size,202)
const admin=createClient(url,process.env.GFH_MAIN_AUTH_SECRET,{auth:{persistSession:false,autoRefreshToken:false}}).auth.admin
const header='fixture,destination,expected_role'
if (!existsSync(journal)) writeFileSync(journal,header+'\n',{flag:'wx',mode:0o600})
const [columns,...lines]=readFileSync(journal,'utf8').trimEnd().split(/\r?\n/)
assert.equal(columns,header)
const known=new Map(lines.map(line=>{const [fixture,destination,role]=line.split(',');return [fixture,{destination,role}]}))
assert.equal(known.size,lines.length)
assert([...known.keys()].every(id=>people.some(p=>p.fixture===id)))
for(const p of people) {
  const old=known.get(p.fixture)
  const result=old?await admin.getUserById(old.destination):await admin.createUser({
    email:p.email,password:randomBytes(48).toString('base64url'),email_confirm:true,ban_duration:'876000h',
    user_metadata:{first_name:p.first,last_name:p.last,phone:p.phone??null},
    app_metadata:{gfh_academic_fixture:p.fixture,gfh_academic_project:ref}
  })
  if(result.error) throw Error('Stop at fixture '+p.fixture+'; verify ownership and Auth status before retry ('+result.error.status+').')
  const u=result.data.user
  assert(u && u.email===p.email && u.app_metadata.gfh_academic_fixture===p.fixture && u.app_metadata.gfh_academic_project===ref && Date.parse(u.banned_until)>Date.now())
  if(old) assert(old.destination===u.id && old.role===p.role)
  else appendFileSync(journal,[p.fixture,u.id,p.role].join(',')+'\n')
}
console.log('Verified 202 banned Auth identities. Employee role setup requires separate authorization.')

