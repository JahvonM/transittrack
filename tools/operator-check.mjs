// Transport operators in the database (docs/operators.md). Runs only against
// an isolated localhost PostgreSQL database, never a hosted project:
//   TT_TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/tt_operator_test node tools/operator-check.mjs
// Applies every migration in order (except the few that need Supabase's own
// sign-in, file storage or scheduler), with records already in place before
// operators existed, then checks:
//   - every existing record belongs to McSween Transport, the default operator,
//     and none looks changed (last-updated time, workshop stock) by it;
//   - the operator migrations are safe to apply twice;
//   - a new record takes its operator from its company, bus, driver or user,
//     keeps one the server named, and otherwise falls back to the default;
//   - a passenger's, driver's or manager's account moves to the operator of
//     the company they join; an admin's or mechanic's never moves.
import fs from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';

const url=process.env.TT_TEST_DATABASE_URL;
if(!url || !['localhost','127.0.0.1'].includes(new URL(url).hostname) || new URL(url).pathname!=='/tt_operator_test') throw Error('Use isolated localhost database tt_operator_test');
const args=[url,'-X','-q','-v','ON_ERROR_STOP=1','-At'];
const sql=async text=>(await promisify(execFile)('psql',[...args,'-c',text],{maxBuffer:4e6})).stdout.trim();
const dir=new URL('../supabase/migrations/',import.meta.url);
// Supabase's own sign-in, storage and scheduler: not in a plain database.
// (The 3D bus scan tables run here, on the small stand-ins made below.)
const NEEDS_SUPABASE=['_link_sign_in_accounts.sql','_storage_areas.sql','_private_chat_media.sql','_storage_copy_per_area.sql','_scheduled_jobs_and_gps_cleanup.sql','_lock_pg_net_to_server.sql','_signup_kiosk_videos.sql','_hotel_reports_schedule.sql','_morning_briefing_schedule.sql','_late_bus_alerts_schedule.sql','_data_retention_schedule.sql'];
const OPERATOR_MIGRATIONS=['_transport_operators.sql','_operator_backfill.sql'];
const files=fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort().filter(f=>!NEEDS_SUPABASE.some(s=>f.endsWith(s)));
const before=files.filter(f=>!OPERATOR_MIGRATIONS.some(s=>f.endsWith(s)) && f<files.find(g=>g.endsWith('_transport_operators.sql')));
const operatorFiles=files.filter(f=>OPERATOR_MIGRATIONS.some(s=>f.endsWith(s)));
assert.equal(operatorFiles.length,2,'both operator migrations');
const apply=async f=>{try{return await sql(fs.readFileSync(new URL(f,dir),'utf8'));}catch(e){throw Error(f+': '+(String(e.stderr||e.message).split('\n').find(l=>l.startsWith('ERROR'))||String(e.stderr||e.message).slice(0,300)));}};

await sql("do $$ declare s text; begin for s in select nspname from pg_namespace where nspname not like 'pg\\_%' and nspname <> 'information_schema' loop execute format('drop schema %I cascade', s); end loop; end $$; create schema public;");
await sql("do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;");
// Stand-ins for Supabase's sign-in users and storage buckets, as far as the 3D
// bus scan tables need them, so those tables are checked like every other.
await sql("create schema auth; create table auth.users(id uuid primary key); create schema storage; create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);");
for(const f of before) await apply(f);

// Records from before operators: a company, its bus and driver, a trip, a
// shelf part used on a workshop job, a passenger.
await sql(`
insert into public.company(id,name) values ('co-1','Hotel One');
insert into public.vehicle(id,name,type,company_id) values ('bus-1','Bus 1','bus','co-1');
insert into public.driver(id,full_name,company_id) values ('drv-1','Dana','co-1');
insert into public.trip(id,vehicle_id,company_id,status) values ('trip-1','bus-1','co-1','scheduled');
insert into public.part(id,part_name,quantity_in_stock) values ('part-1','Oil filter',5);
insert into public.workshop_job(id,vehicle_kind,vehicle_id,title) values ('job-1','bus','bus-1','Service');
insert into public.workshop_job_part(id,job_id,part_id,part_name,qty) values ('jp-1','job-1','part-1','Oil filter',2);
insert into public.app_user(id,email,role,company_id) values ('u-1','rider@test.invalid','staff','co-1');
insert into auth.users(id) values ('8d9c1c2e-0000-4a4a-9b9b-000000000001');
insert into public.vehicle_3d_scan(id,vehicle_id,company_id,created_by) values ('3d000000-0000-4000-8000-000000000001','bus-1','co-1','8d9c1c2e-0000-4a4a-9b9b-000000000001');
update public.trip set updated_date='2026-01-01T00:00:00Z';
update public.company set updated_date='2026-01-01T00:00:00Z';`);
const stockBefore=await sql("select quantity_in_stock from public.part where id='part-1'");
const tripUpdated=await sql("select updated_date from public.trip where id='trip-1'");

for(const f of operatorFiles) await apply(f);
// Safe to apply twice.
for(const f of operatorFiles) await apply(f);
const later=files.filter(f=>f>operatorFiles[1]);
// Tables added after the operators migrations get their operator in a later
// migration: a staff shift saved before that one takes its company's operator.
const staffOperators=later.find(f=>f.endsWith('_staff_schedule_operators.sql'));
assert.ok(staffOperators,'the staff schedule operators migration');
for(const f of later.filter(f=>f<staffOperators)) await apply(f);
await sql(`insert into public.staff_shift(id,company_id,name) values ('shift-1','co-1','Morning');
insert into public.schedule_holiday(id,company_id,date,kind) values ('hol-1','co-1','2026-12-26','removed');
update public.staff_shift set updated_date='2026-01-01T00:00:00Z';`);
for(const f of later.filter(f=>f>=staffOperators)) await apply(f);
// The later operator migrations are safe to apply twice as well.
for(const f of later.filter(f=>f.endsWith('_user_follows_company.sql') || f.endsWith('_vehicle_3d_scan_operator.sql') || f===staffOperators)) await apply(f);
assert.equal(later.filter(f=>f.endsWith('_vehicle_3d_scan_operator.sql')).length,1,'the 3D bus scan operators migration');
assert.equal(later.filter(f=>f.endsWith('_user_follows_company.sql')).length,1,'the account-follows-company migration');

assert.equal(await sql("select count(*) from public.transport_operator where is_default"),'1');
const def=await sql("select id from public.transport_operator where is_default");
assert.equal(def,'op-mcsween');
for(const [table,id] of [['staff_shift','shift-1'],['schedule_holiday','hol-1'],['company','co-1'],['vehicle','bus-1'],['driver','drv-1'],['trip','trip-1'],['part','part-1'],['workshop_job','job-1'],['workshop_job_part','jp-1'],['app_user','u-1'],['vehicle_3d_scan','3d000000-0000-4000-8000-000000000001']]) {
  assert.equal(await sql(`select operator_id from public.${table} where id='${id}'`),def,table);
}
const tables=(await sql("select string_agg(table_name,',') from information_schema.columns where table_schema='public' and column_name='operator_id'")).split(',');
assert.ok(tables.length>=70,'operator column on every business table');
// A table with records for a company is a business table: it needs an
// operator too (a new feature's table that forgot one is caught here).
const companyTables=(await sql("select string_agg(table_name,',') from information_schema.columns where table_schema='public' and column_name='company_id'")).split(',');
assert.deepEqual(companyTables.filter(t=>!tables.includes(t)),[],'every table with a company also has an operator');
assert.equal(await sql("select updated_date from public.staff_shift where id='shift-1'"),'2026-01-01 00:00:00+00','staff shift last-updated time unchanged by the backfill');
for(const t of tables) assert.equal(await sql(`select count(*) from public.${t} where operator_id is null`),'0',t);
assert.equal(await sql("select quantity_in_stock from public.part where id='part-1'"),stockBefore,'stock unchanged by the backfill');
assert.equal(await sql("select updated_date from public.trip where id='trip-1'"),tripUpdated,'last-updated time unchanged by the backfill');
console.log('PASS: every existing record belongs to the default operator, nothing looks changed, and the migrations apply twice');

// New records.
await sql(`
insert into public.transport_operator(id,name,slug) values ('op-x','Other Transport','other');
insert into public.company(id,name,operator_id) values ('co-x','Hotel X','op-x');
insert into public.vehicle(id,name,type,company_id) values ('bus-x','Bus X','bus','co-x');
insert into public.vehicle(id,name,type,operator_id) values ('bus-x2','Spare X','bus','op-x');
insert into public.driver(id,full_name,operator_id) values ('drv-x','Xavi','op-x');
insert into public.trip(id,vehicle_id,company_id,status) values ('trip-x','bus-x','co-x','scheduled');
insert into public.driver_document(id,driver_id,kind) values ('doc-x','drv-x','license');
insert into public.location_ping(id,vehicle_id,company_id,lat,lng,recorded_at) values ('ping-x','bus-x2','co-x',12.0,-61.7,now());
insert into public.workshop_job(id,vehicle_kind,vehicle_id,title) values ('job-x','bus','bus-x2','Brakes');
insert into public.app_user(id,email,role,company_id) values ('u-x','x@test.invalid','staff','co-x');
insert into public.company_membership(id,user_id,company_id,scope,active) values ('m-x','u-x','co-x','passenger',true);
insert into public.role_assignment(id,user_id,role_id) values ('ra-x','u-x','');
insert into public.place(id,name) values ('place-0','Airport');
insert into public.staff_shift(id,company_id,name) values ('shift-x','co-x','Night');
insert into public.staff_shift_assignment(id,company_id,person_key,user_id) values ('sa-x','co-x','user:u-x','u-x');
insert into public.schedule_holiday(id,company_id,date,kind,name) values ('hol-x','co-x','2026-12-31','extra','Hotel party');
insert into public.trip(id,vehicle_id,company_id,status,operator_id) values ('trip-named','bus-1','co-1','scheduled','op-x');
insert into public.vehicle_3d_scan(id,vehicle_id,company_id,created_by) values ('3d000000-0000-4000-8000-0000000000ab','bus-x','co-x','8d9c1c2e-0000-4a4a-9b9b-000000000001');`);
const expected={company:['co-x','op-x'],vehicle:['bus-x','op-x'],trip:['trip-x','op-x'],driver_document:['doc-x','op-x'],location_ping:['ping-x','op-x'],workshop_job:['job-x','op-x'],app_user:['u-x','op-x'],company_membership:['m-x','op-x'],role_assignment:['ra-x','op-x'],staff_shift:['shift-x','op-x'],staff_shift_assignment:['sa-x','op-x'],schedule_holiday:['hol-x','op-x'],vehicle_3d_scan:['3d000000-0000-4000-8000-0000000000ab','op-x'],place:['place-0',def]};
for(const [table,[id,op]] of Object.entries(expected)) assert.equal(await sql(`select operator_id from public.${table} where id='${id}'`),op,table);
assert.equal(await sql("select operator_id from public.trip where id='trip-named'"),'op-x','an operator the server named is kept');
assert.equal(await sql("select count(*) from public.transport_operator where is_default"),'1');
await assert.rejects(sql("insert into public.transport_operator(id,name,is_default) values ('op-y','Y',true)"),/duplicate key/,'only one default operator');
console.log('PASS: new records take the operator of their company, bus, driver or user, keep a named one, and otherwise the default');

// Accounts follow the company they join.
await sql(`insert into public.app_user(id,email,role) values ('u-join','join@test.invalid','staff'),('u-mgr','mgr@test.invalid','company'),('u-adm','adm@test.invalid','admin'),('u-drv','drv@test.invalid','driver');
insert into public.company_membership(id,user_id,company_id,scope,active) values ('m-join','u-join','co-x','passenger',true),('m-adm','u-adm','co-x','manager',true),('m-off','u-mgr','co-x','manager',false);
update public.app_user set company_id='co-x' where id in ('u-drv','u-adm');`);
assert.equal(await sql("select operator_id from public.app_user where id='u-join'"),'op-x','a passenger joining a company moves to its operator');
assert.equal(await sql("select operator_id from public.app_user where id='u-mgr'"),def,'an inactive membership moves nobody');
await sql("update public.company_membership set active=true where id='m-off'");
assert.equal(await sql("select operator_id from public.app_user where id='u-mgr'"),'op-x','a membership switched on moves the manager');
assert.equal(await sql("select operator_id from public.app_user where id='u-drv'"),'op-x','an account given a company moves to its operator');
assert.equal(await sql("select operator_id from public.app_user where id='u-adm'"),def,'an admin never moves by themselves');
await sql("insert into public.company_membership(id,user_id,company_id,scope,active) values ('m-back','u-join','co-1','passenger',true)");
assert.equal(await sql("select operator_id from public.app_user where id='u-join'"),def,'joining a company of another operator moves them again');
console.log('PASS: passengers, drivers and managers move to the operator of the company they join; admins never do');


// Deleting an operator: only a closed one that isn't McSween Transport and has
// no main admin; everything of it goes in one step, nothing of anyone else's.
await sql(`insert into public.transport_operator(id,name,slug,status) values ('op-del','Gone Tours','gone','active');
insert into public.company(id,name,operator_id) values ('co-del','Gone Hotel','op-del');
insert into public.driver(id,full_name,operator_id,auth_user_id) values ('drv-del','Dee','op-del','phone-sign-in-1');
insert into public.vehicle(id,name,type,company_id,driver_id) values ('bus-del','Bus D','bus','co-del','drv-del');
insert into public.trip(id,vehicle_id,company_id,status) values ('trip-del','bus-del','co-del','scheduled');
insert into public.part(id,part_name,quantity_in_stock,operator_id) values ('part-del','Belt',2,'op-del');
insert into public.app_user(id,email,role,company_id,auth_user_id) values ('u-del','gone@test.invalid','staff','co-del','8d9c1c2e-1111-4a4a-9b9b-222222222222');
insert into public.vehicle_3d_scan(id,vehicle_id,company_id,created_by) values ('3d000000-0000-4000-8000-0000000000de','bus-del','co-del','8d9c1c2e-0000-4a4a-9b9b-000000000001');
insert into public.vehicle_3d_photo(scan_id,object_path,capture_pass,bytes,content_type) values ('3d000000-0000-4000-8000-0000000000de','3d000000-0000-4000-8000-0000000000de/3d000000-0000-4000-8000-0000000000f1.jpg','lower',1000,'image/jpeg');
update public.app_user set viewing_operator_id='op-del' where id='u-adm';`);
const deleteOp = (id) => sql(`select public.tt_delete_operator('${id}')`);
await assert.rejects(deleteOp('op-del'), /Close the operator first/, 'an open operator is not deleted');
await assert.rejects(deleteOp(def), /can't be deleted/, 'McSween Transport is never deleted');

// Closing keeps its records but switches off its accounts and tablets; a main
// admin and anyone already switched off stay as they were; reopening switches
// back on exactly those closing switched off.
await sql(`insert into public.app_user(id,email,role,company_id,disabled) values ('u-off','off@test.invalid','staff','co-del',true);
insert into public.kiosk_device(id,label,kiosk_type,operator_id,status) values ('kd-del','Bus tablet','driver','op-del','active'),('kd-old','Old tablet','driver','op-del','revoked');
update public.app_user set viewing_operator_id='op-del' where id='u-adm';`);
await assert.rejects(sql(`select public.tt_close_operator('${def}','Owner')`), /can't be closed/, 'McSween Transport is never closed');
const closed = JSON.parse(await sql("select public.tt_close_operator('op-del','Owner')"));
assert.deepEqual(closed, { operator: 'Gone Tours', accounts: 1, devices: 1 });
assert.equal(await sql("select string_agg(id||'='||coalesce(disabled,false)::text, ',' order by id) from public.app_user where id in ('u-del','u-off')"), 'u-del=true,u-off=true');
assert.equal(await sql("select string_agg(id||'='||status, ',' order by id) from public.kiosk_device where operator_id='op-del'"), 'kd-del=revoked,kd-old=revoked');
assert.equal(await sql("select coalesce(viewing_operator_id,'') from public.app_user where id='u-adm'"), '', 'whoever was looking at it goes back');
assert.equal(await sql("select count(*) from public.trip where id='trip-del'"), '1', 'its records are kept');
await assert.rejects(sql("select public.tt_close_operator('op-del','Owner')"), /already closed/);
const reopened = JSON.parse(await sql("select public.tt_reopen_operator('op-del')"));
assert.deepEqual(reopened, { operator: 'Gone Tours', accounts: 1, devices: 1 });
assert.equal(await sql("select string_agg(id||'='||coalesce(disabled,false)::text, ',' order by id) from public.app_user where id in ('u-del','u-off')"), 'u-del=false,u-off=true', 'only the accounts closing switched off come back');
assert.equal(await sql("select string_agg(id||'='||status, ',' order by id) from public.kiosk_device where operator_id='op-del'"), 'kd-del=active,kd-old=revoked');
assert.equal(await sql("select status from public.transport_operator where id='op-del'"), 'active');
await assert.rejects(sql("select public.tt_reopen_operator('op-del')"), /isn't closed/);
console.log('PASS: closing an operator switches off its people and tablets and keeps its records; reopening brings back exactly those');

await sql("select public.tt_close_operator('op-del','Owner')");
await sql("update public.app_user set viewing_operator_id='op-del' where id='u-adm'");
await sql("update public.app_user set platform_owner=true, operator_id='op-del' where id='u-mgr'");
await assert.rejects(deleteOp('op-del'), /main admin/, 'not while a main admin belongs to it');
await sql("update public.app_user set platform_owner=false, operator_id='op-x' where id='u-mgr'");
const companiesBefore = await sql("select count(*) from public.company where operator_id<>'op-del'");
const result = JSON.parse(await deleteOp('op-del'));
assert.equal(result.operator, 'Gone Tours');
assert.deepEqual([...result.sign_ins].sort(), ['8d9c1c2e-1111-4a4a-9b9b-222222222222', 'phone-sign-in-1']);
for (const t of tables) assert.equal(await sql(`select count(*) from public.${t} where operator_id='op-del'`), '0', `${t} emptied`);
assert.equal(await sql("select count(*) from public.transport_operator where id='op-del'"), '0', 'the operator itself is gone');
assert.equal(await sql("select coalesce(viewing_operator_id,'') from public.app_user where id='u-adm'"), '', 'nobody is left looking at it');
assert.equal(await sql("select count(*) from public.company where operator_id<>'op-del'"), companiesBefore, "other operators' records stay");
assert.equal(await sql("select count(*) from public.vehicle where id in ('bus-1','bus-x','bus-x2')"), '3');
assert.equal(await sql("select count(*) from public.vehicle_3d_photo where scan_id='3d000000-0000-4000-8000-0000000000de'"), '0', 'its 3D scan photos go with the scan');
assert.equal(await sql("select count(*) from public.vehicle_3d_scan where operator_id<>'op-del'"), '2', "other operators' 3D scans stay");
for (const call of ["tt_delete_operator('op-x')", "tt_close_operator('op-x','x')", "tt_reopen_operator('op-x')"]) {
  await assert.rejects(sql(`set role authenticated; select public.${call}`), /permission denied/, 'the app itself cannot call ' + call);
}
console.log('PASS: deleting an operator takes only a closed one and everything of it, never McSween Transport, a main admin\'s or anyone else\'s');
