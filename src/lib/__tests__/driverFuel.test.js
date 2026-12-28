import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { load, mock, request } from '../../../security-tests/helpers.js';
import { driverFuelEntry, movesOdometer } from '../../../base44/shared/fuelLog.ts';

const hash = (s) => createHash('sha256').update(s).digest('hex');
async function setup() {
  const sdk = mock(null), d = sdk.tables.KioskDevice[0]; d.kiosk_type = 'driver';
  Object.assign(sdk.tables.Vehicle[0], { current_odometer: 50000, driver_name: 'Kevin Charles' });
  const token = 'a'.repeat(64);
  sdk.tables.DeviceCredential = [{ id: 'dc', device_id: d.id, token_hash: hash(token), company_id: d.company_id, vehicle_id: d.vehicle_id,
    kiosk_type: d.kiosk_type, pairing_code_hash: hash(d.pairing_code), expires_at: '2099-01-01T00:00:00Z' }];
  sdk.tables.FuelEntry = [];
  const api = load('driverSession', sdk, ['issueGrant']);
  const grant = await api.issueGrant(sdk, d, 'driver', d.vehicle_id, 3600000);
  const body = { device_id: d.id, device_token: token, driver_grant: grant, expected_device_id: d.id, expected_company_id: d.company_id, expected_vehicle_id: d.vehicle_id };
  const send = async (data) => { const r = await api.default(request({ ...body, ...data })); return { status: r.status, body: await r.json() }; };
  return { sdk, send, d };
}

describe('drivers log fuel for their own bus', () => {
  it('saves the fill for the signed-in bus and moves its mileage on', async () => {
    const { sdk, send, d } = await setup();
    const r = await send({ action: 'log_fuel', litres: 45.5, cost: 330, odometer: 50420, vehicle_id: 'someone-elses-bus' });
    expect(r.status).toBe(200);
    expect(r.body.fuel).toMatchObject({ litres: 45.5, cost: 330, odometer: 50420 });
    expect(sdk.tables.FuelEntry).toHaveLength(1);
    expect(sdk.tables.FuelEntry[0]).toMatchObject({ vehicle_id: d.vehicle_id, company_id: d.company_id, litres: 45.5, currency: 'XCD', entered_by_name: 'Kevin Charles' });
    expect(sdk.tables.Vehicle[0].current_odometer).toBe(50420);
  });
  it('refuses bad litres and never writes', async () => {
    const { sdk, send } = await setup();
    for (const litres of [0, -5, 5000, 'lots']) expect((await send({ action: 'log_fuel', litres })).status).toBe(400);
    expect(sdk.tables.FuelEntry).toEqual([]);
  });
  it('needs a paired, verified driver device', async () => {
    const { sdk, send } = await setup();
    sdk.tables.VerificationGrant[0].expires_at = '2000-01-01T00:00:00Z';
    expect((await send({ action: 'log_fuel', litres: 40 })).status).toBe(401);
    expect(sdk.tables.FuelEntry).toEqual([]);
  });
});

describe('the fuel rules', () => {
  const bus = { id: 'v1', name: 'Bus 1', company_id: 'a', current_odometer: 50000 };
  it('checks cost and odometer and rounds', () => {
    expect(driverFuelEntry({ litres: '40.456', cost: '' }, bus, 'Ann').entry).toMatchObject({ litres: 40.46, cost: null, odometer: null, entered_by_name: 'Ann' });
    expect(driverFuelEntry({ litres: 40, cost: -1 }, bus, '').error).toBe('Check the cost.');
    expect(driverFuelEntry({ litres: 40, odometer: 9e9 }, bus, '').error).toBe('Check the odometer reading.');
    expect(driverFuelEntry({ litres: 40 }, null, '').error).toBe('Choose your bus first.');
  });
  it('moves mileage only forward and not by a typing-mistake jump', () => {
    expect(movesOdometer({ odometer: 50500 }, bus)).toBe(true);
    expect(movesOdometer({ odometer: 49000 }, bus)).toBe(false);
    expect(movesOdometer({ odometer: 150000 }, bus)).toBe(false);
    expect(movesOdometer({ odometer: null }, bus)).toBe(false);
  });
});
