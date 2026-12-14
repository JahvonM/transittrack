-- Transport operators (docs/operators.md), step 2: every business record
-- belongs to one operator. McSween Transport is the default operator: every
-- record that existed before operators belongs to it, and a record falls back
-- to it when nothing else names an operator.
--
-- 1. The default operator, with a fixed id so this is safe to run twice.
-- 2. Every existing row gets it. The tables' own update rules (last-updated
--    time, workshop stock) are switched off just for this, so no record looks
--    changed and no stock moves.
-- 3. tt_fill_operator() stamps each new row that doesn't name an operator
--    with the operator of its company, bus, driver or user, else the default.
--    The server names the operator for what admins create (entityAccess);
--    this covers everything else.

insert into public.transport_operator (id, name, slug, is_default, status)
values ('op-mcsween', 'McSween Transport', 'mcsween', true, 'active')
on conflict (id) do nothing;
create unique index if not exists transport_operator_one_default_idx on public.transport_operator (is_default) where is_default;
create unique index if not exists transport_operator_slug_idx on public.transport_operator (slug) where slug is not null;

do $$
declare
  t text;
  def text := (select id from public.transport_operator where is_default limit 1);
begin
  foreach t in array array['company', 'vehicle', 'driver', 'app_user', 'access_role', 'advertisement', 'app_support_setting', 'audit_log', 'booking_request', 'broadcast', 'card_holder', 'catalogue_group', 'client', 'company_access_grant', 'company_membership', 'contact', 'device_credential', 'driver_document', 'driver_pin_credential', 'driver_request', 'driver_shift', 'driving_event', 'fault', 'front_desk_sign_ins', 'group_message', 'guide_document', 'guide_fact', 'incident', 'inspection', 'inspection_result', 'inspection_template', 'invoice', 'kiosk_device', 'location_ping', 'lost_item_report', 'maintenance_schedule', 'maintenance_settings', 'nfc_card', 'notification_log', 'notification_setting', 'office_display', 'part', 'part_diagram', 'part_interchange', 'passenger_access_credential', 'passenger_case', 'passenger_one_time_credential', 'phone_unlock', 'place', 'push_token', 'ride_exception', 'role_assignment', 'route', 'route_travel_times', 'sign_in_device', 'signup_alert', 'signup_day', 'signup_day_person', 'signup_help', 'staff_check_in', 'tablet_recording_session', 'tablet_support_session', 'torque_spec', 'trip', 'vehicle_guide', 'verification_grant', 'workplace', 'workshop_job', 'workshop_job_part', 'workshop_vehicle'] loop
    execute format('alter table public.%I disable trigger user', t);
    execute format('update public.%I set operator_id = $1 where operator_id is null or operator_id = %L', t, '') using def;
    execute format('alter table public.%I enable trigger user', t);
  end loop;
end $$;

create or replace function public.tt_fill_operator() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := to_jsonb(new);
  op text := nullif(r->>'operator_id', '');
begin
  if op is null and nullif(r->>'company_id', '') is not null then
    select c.operator_id into op from public.company c where c.id = r->>'company_id';
  end if;
  if op is null and nullif(r->>'vehicle_id', '') is not null then
    select v.operator_id into op from public.vehicle v where v.id = r->>'vehicle_id';
  end if;
  if op is null and nullif(r->>'driver_id', '') is not null then
    select d.operator_id into op from public.driver d where d.id = r->>'driver_id';
  end if;
  if op is null and nullif(r->>'user_id', '') is not null then
    select u.operator_id into op from public.app_user u where u.id = r->>'user_id';
  end if;
  if op is null then
    select o.id into op from public.transport_operator o where o.is_default limit 1;
  end if;
  new.operator_id := op;
  return new;
end $$;
revoke all on function public.tt_fill_operator() from public, anon, authenticated;

create or replace trigger company_fill_operator before insert on public.company for each row execute function public.tt_fill_operator();
create or replace trigger vehicle_fill_operator before insert on public.vehicle for each row execute function public.tt_fill_operator();
create or replace trigger driver_fill_operator before insert on public.driver for each row execute function public.tt_fill_operator();
create or replace trigger app_user_fill_operator before insert on public.app_user for each row execute function public.tt_fill_operator();
create or replace trigger access_role_fill_operator before insert on public.access_role for each row execute function public.tt_fill_operator();
create or replace trigger advertisement_fill_operator before insert on public.advertisement for each row execute function public.tt_fill_operator();
create or replace trigger app_support_setting_fill_operator before insert on public.app_support_setting for each row execute function public.tt_fill_operator();
create or replace trigger audit_log_fill_operator before insert on public.audit_log for each row execute function public.tt_fill_operator();
create or replace trigger booking_request_fill_operator before insert on public.booking_request for each row execute function public.tt_fill_operator();
create or replace trigger broadcast_fill_operator before insert on public.broadcast for each row execute function public.tt_fill_operator();
create or replace trigger card_holder_fill_operator before insert on public.card_holder for each row execute function public.tt_fill_operator();
create or replace trigger catalogue_group_fill_operator before insert on public.catalogue_group for each row execute function public.tt_fill_operator();
create or replace trigger client_fill_operator before insert on public.client for each row execute function public.tt_fill_operator();
create or replace trigger company_access_grant_fill_operator before insert on public.company_access_grant for each row execute function public.tt_fill_operator();
create or replace trigger company_membership_fill_operator before insert on public.company_membership for each row execute function public.tt_fill_operator();
create or replace trigger contact_fill_operator before insert on public.contact for each row execute function public.tt_fill_operator();
create or replace trigger device_credential_fill_operator before insert on public.device_credential for each row execute function public.tt_fill_operator();
create or replace trigger driver_document_fill_operator before insert on public.driver_document for each row execute function public.tt_fill_operator();
create or replace trigger driver_pin_credential_fill_operator before insert on public.driver_pin_credential for each row execute function public.tt_fill_operator();
create or replace trigger driver_request_fill_operator before insert on public.driver_request for each row execute function public.tt_fill_operator();
create or replace trigger driver_shift_fill_operator before insert on public.driver_shift for each row execute function public.tt_fill_operator();
create or replace trigger driving_event_fill_operator before insert on public.driving_event for each row execute function public.tt_fill_operator();
create or replace trigger fault_fill_operator before insert on public.fault for each row execute function public.tt_fill_operator();
create or replace trigger front_desk_sign_ins_fill_operator before insert on public.front_desk_sign_ins for each row execute function public.tt_fill_operator();
create or replace trigger group_message_fill_operator before insert on public.group_message for each row execute function public.tt_fill_operator();
create or replace trigger guide_document_fill_operator before insert on public.guide_document for each row execute function public.tt_fill_operator();
create or replace trigger guide_fact_fill_operator before insert on public.guide_fact for each row execute function public.tt_fill_operator();
create or replace trigger incident_fill_operator before insert on public.incident for each row execute function public.tt_fill_operator();
create or replace trigger inspection_fill_operator before insert on public.inspection for each row execute function public.tt_fill_operator();
create or replace trigger inspection_result_fill_operator before insert on public.inspection_result for each row execute function public.tt_fill_operator();
create or replace trigger inspection_template_fill_operator before insert on public.inspection_template for each row execute function public.tt_fill_operator();
create or replace trigger invoice_fill_operator before insert on public.invoice for each row execute function public.tt_fill_operator();
create or replace trigger kiosk_device_fill_operator before insert on public.kiosk_device for each row execute function public.tt_fill_operator();
create or replace trigger location_ping_fill_operator before insert on public.location_ping for each row execute function public.tt_fill_operator();
create or replace trigger lost_item_report_fill_operator before insert on public.lost_item_report for each row execute function public.tt_fill_operator();
create or replace trigger maintenance_schedule_fill_operator before insert on public.maintenance_schedule for each row execute function public.tt_fill_operator();
create or replace trigger maintenance_settings_fill_operator before insert on public.maintenance_settings for each row execute function public.tt_fill_operator();
create or replace trigger nfc_card_fill_operator before insert on public.nfc_card for each row execute function public.tt_fill_operator();
create or replace trigger notification_log_fill_operator before insert on public.notification_log for each row execute function public.tt_fill_operator();
create or replace trigger notification_setting_fill_operator before insert on public.notification_setting for each row execute function public.tt_fill_operator();
create or replace trigger office_display_fill_operator before insert on public.office_display for each row execute function public.tt_fill_operator();
create or replace trigger part_fill_operator before insert on public.part for each row execute function public.tt_fill_operator();
create or replace trigger part_diagram_fill_operator before insert on public.part_diagram for each row execute function public.tt_fill_operator();
create or replace trigger part_interchange_fill_operator before insert on public.part_interchange for each row execute function public.tt_fill_operator();
create or replace trigger passenger_access_credential_fill_operator before insert on public.passenger_access_credential for each row execute function public.tt_fill_operator();
create or replace trigger passenger_case_fill_operator before insert on public.passenger_case for each row execute function public.tt_fill_operator();
create or replace trigger passenger_one_time_credential_fill_operator before insert on public.passenger_one_time_credential for each row execute function public.tt_fill_operator();
create or replace trigger phone_unlock_fill_operator before insert on public.phone_unlock for each row execute function public.tt_fill_operator();
create or replace trigger place_fill_operator before insert on public.place for each row execute function public.tt_fill_operator();
create or replace trigger push_token_fill_operator before insert on public.push_token for each row execute function public.tt_fill_operator();
create or replace trigger ride_exception_fill_operator before insert on public.ride_exception for each row execute function public.tt_fill_operator();
create or replace trigger role_assignment_fill_operator before insert on public.role_assignment for each row execute function public.tt_fill_operator();
create or replace trigger route_fill_operator before insert on public.route for each row execute function public.tt_fill_operator();
create or replace trigger route_travel_times_fill_operator before insert on public.route_travel_times for each row execute function public.tt_fill_operator();
create or replace trigger sign_in_device_fill_operator before insert on public.sign_in_device for each row execute function public.tt_fill_operator();
create or replace trigger signup_alert_fill_operator before insert on public.signup_alert for each row execute function public.tt_fill_operator();
create or replace trigger signup_day_fill_operator before insert on public.signup_day for each row execute function public.tt_fill_operator();
create or replace trigger signup_day_person_fill_operator before insert on public.signup_day_person for each row execute function public.tt_fill_operator();
create or replace trigger signup_help_fill_operator before insert on public.signup_help for each row execute function public.tt_fill_operator();
create or replace trigger staff_check_in_fill_operator before insert on public.staff_check_in for each row execute function public.tt_fill_operator();
create or replace trigger tablet_recording_session_fill_operator before insert on public.tablet_recording_session for each row execute function public.tt_fill_operator();
create or replace trigger tablet_support_session_fill_operator before insert on public.tablet_support_session for each row execute function public.tt_fill_operator();
create or replace trigger torque_spec_fill_operator before insert on public.torque_spec for each row execute function public.tt_fill_operator();
create or replace trigger trip_fill_operator before insert on public.trip for each row execute function public.tt_fill_operator();
create or replace trigger vehicle_guide_fill_operator before insert on public.vehicle_guide for each row execute function public.tt_fill_operator();
create or replace trigger verification_grant_fill_operator before insert on public.verification_grant for each row execute function public.tt_fill_operator();
create or replace trigger workplace_fill_operator before insert on public.workplace for each row execute function public.tt_fill_operator();
create or replace trigger workshop_job_fill_operator before insert on public.workshop_job for each row execute function public.tt_fill_operator();
create or replace trigger workshop_job_part_fill_operator before insert on public.workshop_job_part for each row execute function public.tt_fill_operator();
create or replace trigger workshop_vehicle_fill_operator before insert on public.workshop_vehicle for each row execute function public.tt_fill_operator();
