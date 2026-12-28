-- The morning briefing email (functions morningBriefing): the scheduler may
-- call it, and it runs every day at 10:30 UTC (6:30 in Grenada). It may only
-- run once in 20 hours unless an admin runs it, so a repeat does nothing.

create or replace function tt_ops.run_scheduled_function(fn text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  token text;
begin
  if fn not in ('weeklyReport', 'maintenanceAlerts', 'inspectionAlerts', 'learnTravelTimes', 'hotelReports', 'morningBriefing') then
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

select cron.schedule('tt-morning-briefing', '30 10 * * *', $cron$select tt_ops.run_scheduled_function('morningBriefing')$cron$);
