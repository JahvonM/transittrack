-- Vehicle data tracking (docs/camera-upgrade/DATA-TRACKING-PROPOSAL.md): rules the table generator
-- does not write. Safe to run twice.
-- 1. New rows take their operator from their company or bus, like every other business table.
-- 2. One usage row per bus per day, and one plan per scope, so reports add to a row instead of
--    creating duplicates.
create or replace trigger vehicle_data_plan_fill_operator before insert on public.vehicle_data_plan for each row execute function public.tt_fill_operator();
create or replace trigger vehicle_data_usage_fill_operator before insert on public.vehicle_data_usage for each row execute function public.tt_fill_operator();
create unique index if not exists vehicle_data_usage_vehicle_day_idx on public.vehicle_data_usage (vehicle_id, day);
create unique index if not exists vehicle_data_plan_scope_idx on public.vehicle_data_plan (scope, coalesce(company_id, ''), coalesce(vehicle_id, ''));
