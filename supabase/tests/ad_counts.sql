-- Isolated database acceptance for ad counts (docs/ads.md): shown and taps
-- add up per ad, place and day; bad counts are refused; browsers can't reach
-- them. Everything is rolled back.
begin;
create function pg_temp.expect(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.refused(statement text, code text) returns text language plpgsql as $$
begin
  execute statement;
  raise exception 'FAILED: accepted %', statement;
exception when others then
  if sqlstate <> code then raise exception 'FAILED: % gave % (%), not %', statement, sqlstate, sqlerrm, code; end if;
  return sqlerrm;
end $$;

set local role service_role;
insert into public.advertisement(id, title) values ('t-ad', 'Island tours'), ('t-ad2', 'Airport pickups');

select pg_temp.expect(public.tt_ad_count('t-ad', 'tablet', 3, 0), 'a tablet count is kept');
select pg_temp.expect(public.tt_ad_count('t-ad', 'tablet', 2, 0), 'a second count from a tablet is kept');
select pg_temp.expect(public.tt_ad_count('t-ad', 'passenger', 1, 1), 'a passenger view and tap are kept');
select pg_temp.expect(public.tt_ad_count('t-ad2', 'office_tv', 4, 0), 'an office TV count is kept');
select pg_temp.expect(not public.tt_ad_count('t-missing', 'tablet', 1, 0), 'a deleted ad is not counted');
select pg_temp.expect((select count(*) from public.tt_ad_counts(array['t-missing'])) = 0, 'a deleted ad gets no row');
-- The server reaches the counts only through these two functions.
select pg_temp.refused($$select * from tt_atomic.ad_count_day$$, '42501');

select pg_temp.expect((select views from public.tt_ad_counts(array['t-ad']) where place = 'tablet') = 5, 'tablet views add up');
select pg_temp.expect((select views_7d from public.tt_ad_counts(array['t-ad']) where place = 'tablet') = 5, 'today is in the last 7 days');
select pg_temp.expect((select taps from public.tt_ad_counts(array['t-ad']) where place = 'passenger') = 1, 'the tap is counted');
select pg_temp.expect((select count(*) from public.tt_ad_counts(array['t-ad'])) = 2, 'only the asked ad comes back, one row per place');
select pg_temp.expect((select count(*) from public.tt_ad_counts(null)) = 0, 'no ads asked: nothing back');

-- Older days: all time keeps them, the last 7 days doesn't.
reset role;
insert into tt_atomic.ad_count_day(ad_id, day, place, views, taps)
  values ('t-ad', (now() at time zone 'America/Grenada')::date - 7, 'tablet', 100, 0),
         ('t-ad', (now() at time zone 'America/Grenada')::date - 6, 'tablet', 10, 0);
set local role service_role;
select pg_temp.expect((select views from public.tt_ad_counts(array['t-ad']) where place = 'tablet') = 115, 'all time includes older days');
select pg_temp.expect((select views_7d from public.tt_ad_counts(array['t-ad']) where place = 'tablet') = 15, 'the last 7 days are today and the 6 before');

select pg_temp.refused($$select public.tt_ad_count('t-ad', 'billboard', 1, 0)$$, '22023');
select pg_temp.refused($$select public.tt_ad_count('t-ad', 'tablet', 1001, 0)$$, '22023');
select pg_temp.refused($$select public.tt_ad_count('t-ad', 'tablet', 0, 0)$$, '22023');
select pg_temp.refused($$select public.tt_ad_count('t-ad', 'tablet', -1, 2)$$, '22023');
select pg_temp.refused($$select public.tt_ad_count('bad id!', 'tablet', 1, 0)$$, '22023');

-- Browsers (signed in or not) can't count or read.
reset role;
set local role authenticated;
select pg_temp.refused($$select public.tt_ad_count('t-ad', 'tablet', 1, 0)$$, '42501');
select pg_temp.refused($$select * from public.tt_ad_counts(array['t-ad'])$$, '42501');
select pg_temp.refused($$select * from tt_atomic.ad_count_day$$, '42501');
reset role;
set local role anon;
select pg_temp.refused($$select public.tt_ad_count('t-ad', 'tablet', 1, 0)$$, '42501');
select pg_temp.refused($$select * from tt_atomic.ad_count_day$$, '42501');
reset role;
rollback;
