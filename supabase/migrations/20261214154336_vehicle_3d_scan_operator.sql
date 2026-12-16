-- Transport operators (docs/operators.md): a 3D bus scan belongs to its
-- company's operator, like every other record kept for a company. Its photos,
-- model and reconstruction job hang off the scan and go with it.
-- Existing scans take their company's operator (else the default); new ones
-- are stamped by tt_fill_operator(). Safe to run twice.

alter table public.vehicle_3d_scan add column if not exists operator_id text;
create index if not exists vehicle_3d_scan_operator_id_idx on public.vehicle_3d_scan (operator_id);

update public.vehicle_3d_scan s
   set operator_id = coalesce(
     (select c.operator_id from public.company c where c.id = s.company_id),
     (select o.id from public.transport_operator o where o.is_default limit 1))
 where s.operator_id is null or s.operator_id = '';

create or replace trigger vehicle_3d_scan_fill_operator before insert on public.vehicle_3d_scan
  for each row execute function public.tt_fill_operator();
