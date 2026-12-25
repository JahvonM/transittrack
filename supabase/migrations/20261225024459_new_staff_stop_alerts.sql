-- New staff get "Bus one stop away" alerts switched on (User.stop_alerts):
-- whenever an account is made staff, by any path (sign-up iPad, company code,
-- invite, Users & roles). Staff can still turn it off in their app; this only
-- acts when the role changes to staff, never on later saves.
-- Applied by hand (Supabase MCP) under this version. Safe to run twice.

create or replace function public.tt_new_staff_stop_alerts() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.role = 'staff' and (tg_op = 'INSERT' or old.role is distinct from 'staff') then
    new.stop_alerts := true;
  end if;
  return new;
end $$;
create or replace trigger app_user_new_staff_stop_alerts before insert or update of role on public.app_user
for each row execute function public.tt_new_staff_stop_alerts();
