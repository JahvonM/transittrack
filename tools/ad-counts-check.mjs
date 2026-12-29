// Ad counts (docs/ads.md) in the database. Runs only against the isolated CI
// PostgreSQL database, never a hosted project.
import fs from 'node:fs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import assert from 'node:assert/strict';
const url=process.env.TT_TEST_DATABASE_URL;
if(!url || !['localhost','127.0.0.1'].includes(new URL(url).hostname) || new URL(url).pathname!=='/tt_ads_test') throw Error('Use isolated localhost database tt_ads_test');
const args=[url,'-X','-v','ON_ERROR_STOP=1','-At'];
const sql=async text=>(await promisify(execFile)('psql',[...args,'-c',text],{maxBuffer:4e6})).stdout.trim();
const migration=name=>fs.readFileSync(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
// Supabase's roles: the service key skips row security; the browser roles
// get table rights by default, so only row security and grants keep them out.
await sql("do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;");
await sql(migration('20261014000000_tables.sql'));
await sql(migration('20261014135142_lock_tables.sql'));
// The ads migration is safe to apply twice.
await sql(migration('20261229032106_ad_schedule.sql'));
await sql(migration('20261229032106_ad_schedule.sql'));
await sql("grant usage on schema public to anon, authenticated, service_role; grant all on all tables in schema public to anon, authenticated, service_role;");
await sql(fs.readFileSync(new URL('../supabase/tests/ad_counts.sql',import.meta.url),'utf8'));
console.log('PASS: counts add up by ad, place and day; bad counts are refused; browsers are kept out');

// Twenty screens send at once: none of their counts is lost.
await sql("set role service_role; insert into public.advertisement(id,title) values ('race-ad','Race') on conflict do nothing;");
await Promise.all(Array.from({length:20},()=>sql("set role service_role; select public.tt_ad_count('race-ad','tablet',1,0);")));
assert.equal(await sql("select views from public.tt_ad_counts(array['race-ad']) where place='tablet';"),'20');
console.log('PASS: twenty counts at once add up to twenty');
