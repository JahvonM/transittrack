-- The monthly hotel reports (functions hotelReports): the scheduler may call
-- it, and it runs every day at 12:40 UTC (8:40 in Grenada). Each hotel that
-- asked gets last month's report once (Company.report_sent_month), so a
-- missed day catches up the next. Safe to run twice.

create or replace function tt_ops.run_scheduled_function(fn text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  token text;
begin
  if fn not in ('weeklyReport', 'maintenanceAlerts', 'inspectionAlerts', 'learnTravelTimes', 'hotelReports') then
    raise exception 'not a scheduled function: %', fn;
  end if;
  select decrypted_secret into token from vault.decrypted_secrets where name = 'tt_scheduler_token';
  return net.http_post(
    url := 'https://ghqpznxqngvhmkiwcauj.supabase.co/functions/v1/' || fn,
    body := '{}'::jsonb,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-tt-scheduler', token,
      -- the project's public key, as the app sends it
      'apikey', 'sb_publishable_XeQJGv6I-Yicnl3WAu659g_Q7AqBc2C'),
    timeout_milliseconds := 120000);
end
$$;
revoke execute on function tt_ops.run_scheduled_function(text) from public, anon, authenticated;

select cron.schedule('tt-hotel-reports', '40 12 * * *', $cron$select tt_ops.run_scheduled_function('hotelReports')$cron$);
