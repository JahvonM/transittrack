// Database acceptance test: ONLY a disposable localhost database named tt_atomic_test.
import {spawn} from 'node:child_process';
import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const connection=process.env.TT_TEST_DATABASE_URL;
if(!connection)throw Error('TT_TEST_DATABASE_URL is required');
const target=new URL(connection);
if(!['127.0.0.1','localhost'].includes(target.hostname)||target.pathname!=='/tt_atomic_test')throw Error('Use only the disposable localhost tt_atomic_test database');
// Wait for close: exit can fire before all piped output has arrived.
function sql(text){return new Promise((resolve,reject)=>{const p=spawn('psql',['-X','-q','-t','-A','-v','ON_ERROR_STOP=1'],{env:{...process.env,PGHOST:target.hostname,PGPORT:target.port||'5432',PGDATABASE:'tt_atomic_test',PGUSER:decodeURIComponent(target.username)||'postgres',PGPASSWORD:decodeURIComponent(target.password)},stdio:['pipe','pipe','pipe']});let out='',err='';p.stdout.on('data',b=>out+=b);p.stderr.on('data',b=>err+=b);p.on('error',reject);p.on('close',code=>code===0?resolve(out.trim()):reject(Error('SQL test failed: '+err.replaceAll(connection,'[redacted]'))));p.stdin.end(text);});}
await sql(`do $$ begin if not exists(select from pg_roles where rolname='anon') then create role anon; end if; if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if; if not exists(select from pg_roles where rolname='service_role') then create role service_role; end if; end $$;`);
await sql(await readFile(new URL('../infra/postgres/001_attempt_budget.sql',import.meta.url),'utf8'));
const scope=randomUUID().replaceAll('-','').repeat(2);
const ids=Array.from({length:20},()=>randomUUID());
const reserve=(key,id,limit=5,window=60000)=>sql(`set role service_role; select public.tt_reserve_attempt('${key}','${id}',${limit},${window});`);
// Every call creates an independent psql process/connection, with no shared JS mutex.
const decisions=await Promise.all(ids.map(id=>reserve(scope,id)));
assert.equal(decisions.filter(x=>x==='t').length,5);
console.log('PASS: 20 independent transactions admit exactly five attempts');
const before=await sql(`select count(*) from tt_atomic.attempt_reservation where scope_hash='${scope}';`);
assert.deepEqual(await Promise.all(ids.map(id=>reserve(scope,id))),decisions);
assert.equal(await sql(`select count(*) from tt_atomic.attempt_reservation where scope_hash='${scope}';`),before);
console.log('PASS: restarted callers recover the same decisions without extra reservations');
await assert.rejects(reserve(scope,ids[0],6),/policy mismatch/);
console.log('PASS: changed policy cannot bypass the budget');
for(const role of ['anon','authenticated']){
 await assert.rejects(sql(`set role ${role};select public.tt_reserve_attempt('${scope}','${randomUUID()}',5,60000);`),/permission denied/);
 await assert.rejects(sql(`set role ${role};select * from tt_atomic.attempt_reservation;`),/permission denied/);
}
console.log('PASS: anonymous and signed-in client roles cannot invoke/read budgets');
await sql(`update tt_atomic.attempt_reservation set attempted_at=clock_timestamp()-interval '61 seconds' where scope_hash='${scope}';`);
assert.equal(await reserve(scope,randomUUID()),'t');
console.log('PASS: rolling-window capacity recovers after expiry');
// Delete only this test's synthetic namespace, retaining other tests' rows.
await sql(`delete from tt_atomic.attempt_reservation where scope_hash='${scope}';delete from tt_atomic.budget_policy where scope_hash='${scope}';`);

await sql(await readFile(new URL('../infra/postgres/002_operation_receipts.sql',import.meta.url),'utf8'));
const opScope=randomUUID().replaceAll('-','').repeat(2),hash='a'.repeat(64),owners=Array.from({length:20},()=>randomUUID());
const claim=(owner,payload=hash)=>sql(`set role service_role; select public.tt_operation_claim('${opScope}','${payload}','${owner}');`).then(JSON.parse);
const claimed=await Promise.all(owners.map(owner=>claim(owner)));
assert.equal(claimed.filter(r=>r.state==='acquired').length,1);
assert.equal(claimed.filter(r=>r.state==='pending').length,19);
const winner=owners[claimed.findIndex(r=>r.state==='acquired')],loser=owners.find(x=>x!==winner);
assert.equal((await claim(winner)).state,'pending');
assert.equal((await claim(randomUUID(),'b'.repeat(64))).state,'conflict');
await sql(`update tt_atomic.operation_receipt set created_at=clock_timestamp()-interval '365 days' where scope_hash='${opScope}';`);
assert.equal((await claim(randomUUID())).state,'pending');
console.log('PASS: twenty independent operation claims have one winner; restart/time cannot reclaim');
const complete=(owner,id)=>sql(`set role service_role; select public.tt_operation_complete('${opScope}','${hash}','${owner}','${id}');`);
await assert.rejects(sql(`set role service_role;select public.tt_operation_complete('${opScope}',null,null,'record-1');`),/Invalid record identity/);
assert.equal(await complete(loser,'wrong'),'f');
assert.equal(await complete(winner,'record-1'),'t');
assert.equal(await complete(winner,'record-1'),'t');
assert.equal(await complete(winner,'record-2'),'f');
assert.deepEqual(await claim(randomUUID()),{state:'done',record_id:'record-1'});
console.log('PASS: owner-bound immutable completion and cross-process result recovery');
for(const role of ['anon','authenticated']) {
 await assert.rejects(sql(`set role ${role};select public.tt_operation_claim('${opScope}','${hash}','${randomUUID()}');`),/permission denied/);
 await assert.rejects(sql(`set role ${role};select public.tt_operation_complete('${opScope}','${hash}','${winner}','record-1');`),/permission denied/);
 await assert.rejects(sql(`set role ${role};select * from tt_atomic.operation_receipt;`),/permission denied/);
}
await assert.rejects(sql('set role service_role;select * from tt_atomic.operation_receipt;'),/permission denied/);
console.log('PASS: receipt table private; only backend service role can invoke RPCs');
await sql(`delete from tt_atomic.operation_receipt where scope_hash='${opScope}';`);

// Each free email service's count for today (supabase/migrations/*_email_send_counts.sql).
const emailCounts=(await readdir(new URL('../supabase/migrations/',import.meta.url))).find(f=>f.endsWith('_email_send_counts.sql'));
await sql(await readFile(new URL('../supabase/migrations/'+emailCounts,import.meta.url),'utf8'));
await sql(await readFile(new URL('../supabase/migrations/'+emailCounts,import.meta.url),'utf8')); // safe to run twice
await sql(`delete from tt_atomic.email_send_day where provider in ('testmail','testfull');`);
const take=(provider,limit=5)=>sql(`set role service_role; select public.tt_email_take('${provider}',${limit});`);
const sends=await Promise.all(Array.from({length:20},()=>take('testmail')));
assert.equal(sends.filter(x=>x==='t').length,5);
console.log('PASS: 20 sends at once take exactly the five left for the day');
await sql(`set role service_role; select public.tt_email_return('testmail',false);`);
assert.equal(await take('testmail'),'t');
assert.equal(await take('testmail'),'f');
console.log('PASS: a send the service did not make is given back, and the limit holds');
assert.equal(await take('testfull',100),'t');
await sql(`set role service_role; select public.tt_email_return('testfull',true);`);
assert.equal(await take('testfull',100),'f');
const usage=JSON.parse(await sql(`set role service_role; select public.tt_email_usage();`));
assert.deepEqual(usage.filter(u=>u.provider.startsWith('test')).sort((a,b)=>a.provider.localeCompare(b.provider)),[{provider:'testfull',sent:0,full:true},{provider:'testmail',sent:5,full:false}]);
console.log('PASS: a service that says it is full is skipped for the rest of the day, and today\'s counts read back');
await assert.rejects(take('Bad Name'),/Invalid email count request/);
await assert.rejects(take('testmail',0),/Invalid email count request/);
for(const role of ['anon','authenticated']){
 await assert.rejects(sql(`set role ${role};select public.tt_email_take('testmail',5);`),/permission denied/);
 await assert.rejects(sql(`set role ${role};select public.tt_email_return('testmail',true);`),/permission denied/);
 await assert.rejects(sql(`set role ${role};select public.tt_email_usage();`),/permission denied/);
 await assert.rejects(sql(`set role ${role};select * from tt_atomic.email_send_day;`),/permission denied/);
}
await assert.rejects(sql('set role service_role;select * from tt_atomic.email_send_day;'),/permission denied/);
console.log('PASS: email counts are private; only the backend can take, give back or read them');
await sql(`delete from tt_atomic.email_send_day where provider in ('testmail','testfull');`);
