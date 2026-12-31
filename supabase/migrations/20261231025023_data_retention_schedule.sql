-- Keep records (shared/dataRetention.ts): every day the database removes
-- rows older than what main admins chose in Admin → Settings → Keep records
-- (public.retention_setting). A kind with no setting, or 0, keeps everything,
-- except GPS positions, which keep the 90 days they always had. Each kind has
-- a shortest time, so a mistake can't clear yesterday's records. Only these
-- fixed tables can be touched.

create or replace function tt_ops.retention_days(kind_name text, fallback integer, shortest integer)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when s.keep_days is null then fallback
    when s.keep_days <= 0 then 0
    else greatest(s.keep_days::integer, shortest)
  end
  from (select (select keep_days from public.retention_setting where kind = kind_name order by updated_date desc nulls last limit 1) as keep_days) s;
$$;
revoke execute on function tt_ops.retention_days(text, integer, integer) from public, anon, authenticated;

-- GPS positions: the daily tt-gps-cleanup job keeps calling this; it now
-- follows the setting (90 days when none is saved, nothing removed for 0).
create or replace function tt_ops.prune_location_pings(keep_days integer default 90, batch integer default 5000, max_batches integer default 400)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  days integer := tt_ops.retention_days('gps', keep_days, 7);
  cutoff timestamptz;
  total bigint := 0;
  n bigint;
  i integer := 0;
begin
  if days <= 0 then return 0; end if;
  cutoff := now() - make_interval(days => days);
  loop
    delete from public.location_ping
     where id in (select id from public.location_ping where recorded_at < cutoff limit batch);
    get diagnostics n = row_count;
    total := total + n;
    i := i + 1;
    exit when n < batch or i >= max_batches;
  end loop;
  return total;
end
$$;
revoke execute on function tt_ops.prune_location_pings(integer, integer, integer) from public, anon, authenticated;

-- Everything else, by created_date, a batch at a time.
create or replace function tt_ops.prune_old_records(batch integer default 5000, max_batches integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  kinds constant text[][] := array[
    array['chat', 'group_message', '30'],
    array['driving_events', 'driving_event', '90'],
    array['notifications', 'notification_log', '30'],
    array['app_errors', 'client_error', '30'],
    array['job_runs', 'job_run', '30'],
    array['audit', 'audit_log', '365']
  ];
  k text[];
  days integer;
  cutoff timestamptz;
  n bigint;
  total bigint;
  i integer;
  result jsonb := '{}'::jsonb;
begin
  foreach k slice 1 in array kinds loop
    days := tt_ops.retention_days(k[1], 0, k[3]::integer);
    if days <= 0 then continue; end if;
    cutoff := now() - make_interval(days => days);
    total := 0; i := 0;
    loop
      execute format('delete from public.%I where id in (select id from public.%I where created_date < $1 limit $2)', k[2], k[2]) using cutoff, batch;
      get diagnostics n = row_count;
      total := total + n;
      i := i + 1;
      exit when n < batch or i >= max_batches;
    end loop;
    result := result || jsonb_build_object(k[1], total);
  end loop;
  result := result || jsonb_build_object('gps', tt_ops.prune_location_pings());
  return result;
end
$$;
revoke execute on function tt_ops.prune_old_records(integer, integer) from public, anon, authenticated;

select cron.schedule('tt-data-cleanup', '45 7 * * *', $cron$select tt_ops.prune_old_records()$cron$);
