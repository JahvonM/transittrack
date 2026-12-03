begin;

insert into public.company(id, name) values ('profile-co', 'Profile test');
insert into public.app_user(id, role, email, full_name, display_name, company_id, disabled) values
  ('profile-user', 'passenger', 'profile@test.invalid', 'Old Name', 'Old Name', 'profile-co', false),
  ('profile-other', 'passenger', 'other@test.invalid', 'Other Person', 'Other Person', 'profile-co', true);
insert into public.company(id, name) values ('profile-other-co', 'Other profile test');
insert into public.company_membership(user_id, company_id, scope, active)
values ('profile-user', 'profile-co', 'passenger', true),
       ('profile-user', 'profile-other-co', 'passenger', true);
insert into public.vehicle(id, name, type, company_id, driver_name)
values ('profile-bus', 'Profile Bus', 'bus', 'profile-co', 'Old Name');
insert into public.contact(id, name, email, type, company_id)
values ('profile-contact', 'Old Name', 'profile@test.invalid', 'passenger', 'profile-co'),
       ('profile-fallback-contact', 'Old Name', 'profile@test.invalid', 'passenger', 'profile-other-co'),
       ('profile-ambiguous-a', 'Sibling A', 'profile@test.invalid', 'passenger', 'profile-co'),
       ('profile-ambiguous-b', 'Sibling B', 'profile@test.invalid', 'passenger', 'profile-co');
insert into public.passenger_access_credential(company_id, token_hash, user_id, contact_id)
values ('profile-co', 'profile-hash', 'profile-user', 'profile-contact');
insert into public.nfc_card(card_uid, holder_source, holder_id, holder_name, company_id)
values ('04A28B22', 'user', 'profile-user', 'Old Name', 'profile-co'),
       ('04A28B23', 'contact', 'profile-contact', 'Old Name', 'profile-co');
insert into public.group_message(id, vehicle_id, company_id, sender_role, sender_id, sender_name, text)
values ('profile-message', 'profile-bus', 'profile-co', 'staff', 'profile-user', 'Old Name', 'Hello');
insert into public.lost_item_report(id, company_id, reporter_id, reporter_name, description)
values ('profile-report', 'profile-co', 'profile-user', 'Old Name', 'Lost item');
insert into public.driver(id, full_name, email, company_id, auth_user_id)
values ('profile-driver', 'Old Name', 'profile@test.invalid', 'profile-co', 'profile-user');
insert into public.nfc_card(card_uid, holder_source, holder_id, holder_name, company_id)
values ('04A28B24', 'driver', 'profile-driver', 'Old Name', 'profile-co');
update public.vehicle set driver_id = 'profile-driver' where id = 'profile-bus';
insert into public.kiosk_device(id, label, kiosk_type, company_id, vehicle_id, driver_id, personal)
values ('profile-device', 'Personal phone', 'driver', 'profile-co', 'profile-bus', 'profile-driver', true);
insert into public.driver_shift(id, vehicle_id, company_id, driver_id, driver_name, started_at, ended_at)
values ('profile-active-shift', 'profile-bus', 'profile-co', 'profile-driver', 'Old Name', now(), null),
       ('profile-past-shift', 'profile-bus', 'profile-co', 'profile-driver', 'Old Name', now() - interval '1 day', now());

create function public.tt_test_profile_name_failure() returns trigger language plpgsql as $$
begin
  if new.sender_name = 'Failed Name' then raise exception 'injected profile sync failure'; end if;
  return new;
end $$;
create trigger tt_test_profile_name_fail before update on public.group_message
  for each row execute function public.tt_test_profile_name_failure();

do $$
declare updated jsonb;
begin
  if has_function_privilege('anon', 'public.tt_update_user_profile(text,jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.tt_update_user_profile(text,jsonb)', 'EXECUTE') then
    raise exception 'Profile RPC is callable by browser roles';
  end if;

  begin
    perform public.tt_update_user_profile(
      'profile-user',
      '{"display_name":"Failed Name","phone":"555-0100","photo_url":"photo.jpg"}'::jsonb
    );
    raise exception 'Failure injection did not run';
  exception when raise_exception then
    if sqlerrm <> 'injected profile sync failure' then raise; end if;
  end;
  if not exists(select 1 from public.app_user where id='profile-user' and display_name='Old Name' and phone is null)
     or not exists(select 1 from public.contact where id='profile-contact' and name='Old Name')
     or (select count(*) from public.nfc_card where card_uid in ('04A28B22', '04A28B23', '04A28B24') and holder_name='Old Name') <> 3 then
    raise exception 'Failed profile sync left partial changes';
  end if;
end $$;
drop trigger tt_test_profile_name_fail on public.group_message;
drop function public.tt_test_profile_name_failure();

do $$
declare updated jsonb;
begin
  updated := public.tt_update_user_profile(
    'profile-user',
    '{"display_name":"New Name","phone":"555-0100","photo_url":"photo.jpg"}'::jsonb
  );
  if updated->>'display_name' <> 'New Name' or updated->>'full_name' <> 'New Name'
     or updated->>'phone' <> '555-0100' or updated->>'photo_url' <> 'photo.jpg' then
    raise exception 'Profile fields were not saved together';
  end if;
  if not exists(select 1 from public.contact where id='profile-contact' and name='New Name')
     or not exists(select 1 from public.nfc_card where card_uid='04A28B22' and holder_name='New Name')
     or (select count(*) from public.nfc_card where card_uid in ('04A28B22', '04A28B23', '04A28B24') and holder_name='New Name') <> 3
     or not exists(select 1 from public.group_message where id='profile-message' and sender_name='New Name')
     or not exists(select 1 from public.lost_item_report where id='profile-report' and reporter_name='New Name')
     or not exists(select 1 from public.driver where id='profile-driver' and full_name='New Name')
     or not exists(select 1 from public.vehicle where id='profile-bus' and driver_name='New Name')
     or not exists(select 1 from public.kiosk_device where id='profile-device' and driver_name='New Name')
     or not exists(select 1 from public.driver_shift where id='profile-active-shift' and driver_name='New Name') then
    raise exception 'Current profile copies were not synchronized';
  end if;
  if not exists(select 1 from public.driver_shift where id='profile-past-shift' and driver_name='Old Name')
     or not exists(select 1 from public.contact where id='profile-ambiguous-a' and name='Sibling A')
     or not exists(select 1 from public.contact where id='profile-ambiguous-b' and name='Sibling B') then
    raise exception 'Historical or ambiguous records were changed';
  end if;
  if not exists(select 1 from public.contact where id='profile-fallback-contact' and name='New Name') then
    raise exception 'Unique passenger contact fallback was not synchronized';
  end if;
  updated := public.tt_update_user_profile('profile-user', '{"full_name":"Alias Name"}'::jsonb);
  if updated->>'display_name' <> 'Alias Name' or updated->>'full_name' <> 'Alias Name'
     or not exists(select 1 from public.contact where id='profile-contact' and name='Alias Name') then
    raise exception 'Legacy full_name profile edit was not synchronized';
  end if;

  begin
    perform public.tt_update_user_profile('profile-user', '{"display_name":"Bad","role":"admin"}'::jsonb);
    raise exception 'Unexpected profile fields were accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.tt_update_user_profile('profile-other', '{"display_name":"Disabled"}'::jsonb);
    raise exception 'Disabled profile update was accepted';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
