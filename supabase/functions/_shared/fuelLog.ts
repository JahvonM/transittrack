// A fill-up a driver logs from the driver tablet or their own phone
// (functions driverSession, action log_fuel), for the bus they are signed in
// to. Same limits as the wall iPad's fuel form (officeDisplay cleanFuel).
export const FUEL_MAX_LITRES = 1000;
export const FUEL_MAX_COST = 100_000;
export const FUEL_MAX_ODOMETER = 5_000_000;
// A reading more than this past the bus's mileage is taken as a typing
// mistake: the fill is saved, the bus's mileage isn't moved.
export const FUEL_ODOMETER_JUMP = 20_000;

const fuelNumber = (v: unknown) => (v === '' || v == null ? null : Number(v));
const fuelName = (v: unknown, max = 60) => String(v ?? '').replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, max);

export function driverFuelEntry(input: any, vehicle: any, driverName: unknown, now = Date.now()): { entry?: any; error?: string } {
  if (!vehicle?.id) return { error: 'Choose your bus first.' };
  const litres = Number(input?.litres), cost = fuelNumber(input?.cost), odometer = fuelNumber(input?.odometer);
  if (!(litres > 0 && litres <= FUEL_MAX_LITRES)) return { error: `Enter the litres, up to ${FUEL_MAX_LITRES}.` };
  if (cost !== null && !(cost >= 0 && cost <= FUEL_MAX_COST)) return { error: 'Check the cost.' };
  if (odometer !== null && !(odometer >= 0 && odometer <= FUEL_MAX_ODOMETER)) return { error: 'Check the odometer reading.' };
  return {
    entry: {
      vehicle_id: vehicle.id, vehicle_name: fuelName(vehicle.name), company_id: vehicle.company_id,
      litres: Math.round(litres * 100) / 100, cost: cost === null ? null : Math.round(cost * 100) / 100, currency: 'XCD',
      odometer: odometer === null ? null : Math.round(odometer), filled_at: new Date(now).toISOString(),
      entered_by_name: fuelName(driverName) || 'Driver',
    },
  };
}

// Should this fill move the bus's mileage on? Only forward, and not by a jump
// that looks like a typing mistake.
export function movesOdometer(entry: any, vehicle: any) {
  if (entry?.odometer == null) return false;
  const now = Number(vehicle?.current_odometer);
  return !Number.isFinite(now) || (entry.odometer > now && entry.odometer - now < FUEL_ODOMETER_JUMP);
}
