-- Late-bus alerts to waiting passengers (functions lateBusAlerts): the
-- scheduler may call it, every 5 minutes from 5:00 to 22:55 in Grenada
-- (9:00-02:55 UTC). Each late run is told once a day, so repeats do nothing.

create or replace function tt_ops.run_scheduled_function(fn text)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  token text;
begin
  if fn not in ('weeklyReport', 'maintenanceAlerts', 'inspectionAlerts', 'learnTravelTimes', 'hotelReports', 'morningBriefing', 'lateBusAlerts') then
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

select cron.schedule('tt-late-bus-alerts', '*/5 0-2,9-23 * * *', $cron$select tt_ops.run_scheduled_function('lateBusAlerts')$cron$);
