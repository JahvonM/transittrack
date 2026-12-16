-- How many emails each free email service has sent today (UTC), so the app
-- moves on to the next one before a service's daily limit
-- (base44/shared/emailProviders.ts). Server only; safe to run again.
create schema if not exists tt_atomic;
revoke all on schema tt_atomic from public, anon, authenticated;

create table if not exists tt_atomic.email_send_day (
 provider text not null check (provider ~ '^[a-z]{2,20}$'),
 day date not null,
 sent integer not null default 0 check (sent >= 0),
 -- Set when the service said it can't send any more today.
 full_at timestamptz,
 primary key (provider, day)
);
alter table tt_atomic.email_send_day enable row level security;
revoke all on tt_atomic.email_send_day from public, anon, authenticated, service_role;

-- Takes one of today's sends for this service: true while it is under
-- p_limit and hasn't said it is full. The check and the count happen together,
-- so a burst can't all pass.
create or replace function public.tt_email_take(p_provider text, p_limit integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
 today date := (pg_catalog.now() at time zone 'utc')::date;
 taken integer;
begin
 if p_provider is null or p_provider !~ '^[a-z]{2,20}$' or p_limit is null or p_limit not between 1 and 100000 then
  raise exception 'Invalid email count request' using errcode = '22023';
 end if;
 insert into tt_atomic.email_send_day (provider, day, sent) values (p_provider, today, 1)
  on conflict (provider, day) do update set sent = tt_atomic.email_send_day.sent + 1
  where tt_atomic.email_send_day.sent < p_limit and tt_atomic.email_send_day.full_at is null
  returning sent into taken;
 return taken is not null;
end $$;

-- Gives back a send the service didn't make; p_full also marks it full for
-- the rest of today.
create or replace function public.tt_email_return(p_provider text, p_full boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare today date := (pg_catalog.now() at time zone 'utc')::date;
begin
 if p_provider is null or p_provider !~ '^[a-z]{2,20}$' then
  raise exception 'Invalid email count request' using errcode = '22023';
 end if;
 update tt_atomic.email_send_day
  set sent = greatest(sent - 1, 0),
      full_at = case when coalesce(p_full, false) then coalesce(full_at, pg_catalog.now()) else full_at end
  where provider = p_provider and day = today;
end $$;

-- Today's counts, for Admin -> Notifications.
create or replace function public.tt_email_usage()
returns jsonb language sql security definer set search_path = '' stable as $$
 select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('provider', provider, 'sent', sent, 'full', full_at is not null)), '[]'::jsonb)
 from tt_atomic.email_send_day
 where day = (pg_catalog.now() at time zone 'utc')::date;
$$;

revoke all on function public.tt_email_take(text, integer) from public, anon, authenticated;
revoke all on function public.tt_email_return(text, boolean) from public, anon, authenticated;
revoke all on function public.tt_email_usage() from public, anon, authenticated;
grant execute on function public.tt_email_take(text, integer) to service_role;
grant execute on function public.tt_email_return(text, boolean) to service_role;
grant execute on function public.tt_email_usage() to service_role;
