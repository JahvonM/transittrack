-- Transport operators, step 3 (docs/operators.md): a passenger's, driver's or
-- company manager's account belongs to the operator of the company they are
-- in, so it shows to that operator's admins and not to another's. It moves
-- when they join a company (an active membership, or their company on the
-- account). Admin and mechanic accounts never move by themselves: they belong
-- to the operator that set them up. Safe to run twice.

create or replace function public.tt_user_follows_company() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  op text;
begin
  if new.company_id is distinct from old.company_id and nullif(new.company_id, '') is not null
     and coalesce(new.role, '') not in ('admin', 'mechanic') then
    select c.operator_id into op from public.company c where c.id = new.company_id;
    if op is not null then new.operator_id := op; end if;
  end if;
  return new;
end $$;
revoke all on function public.tt_user_follows_company() from public, anon, authenticated;
create or replace trigger app_user_follows_company before update of company_id on public.app_user
  for each row execute function public.tt_user_follows_company();

create or replace function public.tt_member_follows_company() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  op text;
begin
  if new.active is true and nullif(new.user_id, '') is not null and nullif(new.company_id, '') is not null then
    select c.operator_id into op from public.company c where c.id = new.company_id;
    if op is not null then
      update public.app_user u set operator_id = op
        where u.id = new.user_id and coalesce(u.role, '') not in ('admin', 'mechanic') and u.operator_id is distinct from op;
    end if;
  end if;
  return null;
end $$;
revoke all on function public.tt_member_follows_company() from public, anon, authenticated;
create or replace trigger company_membership_follows_company after insert or update of active, company_id on public.company_membership
  for each row execute function public.tt_member_follows_company();
