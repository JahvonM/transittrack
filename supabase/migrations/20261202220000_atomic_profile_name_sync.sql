create or replace function public.tt_update_user_profile(p_user_id text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  person public.app_user%rowtype;
  next_name text;
  contact_ids text[];
  driver_ids text[];
  field text;
begin
  if p_user_id is null or p_user_id = '' or jsonb_typeof(p_data) is distinct from 'object'
     or not (p_data ? 'display_name' or p_data ? 'full_name')
     or exists (
       select 1 from jsonb_object_keys(p_data) as fields(key)
       where fields.key not in ('display_name', 'full_name', 'phone', 'photo_url')
     ) then
    raise exception 'Invalid profile update' using errcode = '22023';
  end if;
  for field in select jsonb_object_keys(p_data)
  loop
    if jsonb_typeof(p_data->field) not in ('string', 'null') then
      raise exception 'Invalid profile update' using errcode = '22023';
    end if;
  end loop;
  if length(trim(coalesce(p_data->>'display_name', p_data->>'full_name', ''))) > 120
     or length(coalesce(p_data->>'phone', '')) > 40 then
    raise exception 'Invalid profile update' using errcode = '22023';
  end if;

  select * into person from public.app_user where id = p_user_id for update;
  if person.id is null or person.disabled is true then
    raise exception 'Profile update refused' using errcode = '42501';
  end if;

  next_name := coalesce(
    nullif(trim(coalesce(p_data->>'display_name', p_data->>'full_name')), ''),
    nullif(trim(person.email), ''),
    nullif(trim(person.full_name), ''),
    ''
  );
  update public.app_user
  set display_name = trim(coalesce(p_data->>'display_name', p_data->>'full_name', '')),
      full_name = next_name,
      phone = case when p_data ? 'phone' then p_data->>'phone' else phone end,
      photo_url = case when p_data ? 'photo_url' then p_data->>'photo_url' else photo_url end
  where id = p_user_id
  returning * into person;

  select coalesce(array_agg(id), '{}'::text[]) into driver_ids
  from public.driver where auth_user_id = p_user_id;

  select coalesce(array_agg(c.id), '{}'::text[]) into contact_ids
  from public.contact c
  where c.id in (
    select pac.contact_id from public.passenger_access_credential pac
    where pac.user_id = p_user_id and pac.contact_id is not null
  ) or (
    person.email is not null
    and lower(trim(c.email)) = lower(trim(person.email))
    and c.type in ('staff', 'passenger')
    and (
      c.company_id = person.company_id
      or exists (
        select 1 from public.company_membership m
        where m.user_id = p_user_id and m.company_id = c.company_id and m.active is true
      )
    )
    and (
      select count(*) from public.contact same_email
      where same_email.company_id = c.company_id
        and lower(trim(same_email.email)) = lower(trim(person.email))
        and same_email.type in ('staff', 'passenger')
    ) = 1
  );
  update public.contact set name = next_name where id = any(contact_ids);

  update public.nfc_card
  set holder_name = next_name
  where is_active is true and (
    (holder_source = 'user' and holder_id = p_user_id)
    or (holder_source = 'contact' and holder_id = any(contact_ids))
    or (holder_source = 'driver' and holder_id = any(driver_ids))
  );

  update public.group_message set sender_name = next_name where sender_id = p_user_id;
  update public.lost_item_report set reporter_name = next_name where reporter_id = p_user_id;

  if cardinality(driver_ids) > 0 then
    update public.driver set full_name = next_name where id = any(driver_ids);
    update public.vehicle set driver_name = next_name
    where driver_id = any(driver_ids)
       or (driver_id is null and person.email is not null and driver_email = person.email);
    update public.kiosk_device set driver_name = next_name
    where personal is true and driver_id = any(driver_ids);
    update public.driver_shift set driver_name = next_name
    where ended_at is null and driver_id = any(driver_ids);
  end if;

  return to_jsonb(person);
end $$;

revoke all on function public.tt_update_user_profile(text, jsonb) from public, anon, authenticated;
grant execute on function public.tt_update_user_profile(text, jsonb) to service_role;
