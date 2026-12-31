// Office displays (base44/functions/officeDisplay): who can manage them, what
// a display credential can and cannot do, what a screen is sent, pairing, and
// the camera safeguards. Simulated server tests; no real screens or tablets.
import {describe, it, expect, beforeEach, afterEach, vi} from 'vitest';
import {load, request, digest, budgetFetchFixture} from './helpers.js';

const NOW = Date.parse('2026-11-01T16:00:00.000Z'); // 12:00 in Grenada
const at = (ms) => new Date(NOW + ms).toISOString();
const MIN = 60_000;
const SECRETS = {
  TT_DURABLE_WRITES_ENABLED: 'true', TT_ATOMIC_STORE_URL: 'https://example.supabase.co',
  TT_ATOMIC_SERVICE_ROLE_KEY: 'sb_secret_synthetic-test-key-never-real',
  TT_SUPPORT_ENABLED: 'true', TT_SUPPORT_TRANSPORT: 'webrtc', TT_SUPPORT_STUN_URL: 'stun:stun.example.test:3478',
};
const OFFER = ['v=0', 'm=video 9 UDP/TLS/RTP/SAVPF 96', 'a=sendonly', 'a=fingerprint:sha-256 ' + Array(32).fill('AB').join(':'), 'a=mid:0'].join('\r\n');
const ANSWER = OFFER.replace('a=sendonly', 'a=recvonly');

function matches(row, query) {
  return Object.entries(query).every(([key, value]) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return Object.entries(value).every(([op, x]) => {
        const v = row[key];
        if (op === '$in') return x.includes(v);
        if (op === '$ne') return v !== x;
        if (op === '$gte') return v != null && String(v) >= String(x);
        if (op === '$lt') return v != null && String(v) < String(x);
        throw new Error('Unsupported operator in test: ' + op);
      });
    }
    return row[key] === value;
  });
}

function client() {
  const tables = {
    User: [
      {id: 'admin-1', role: 'admin', platform_owner: true, email: 'boss@test.invalid', full_name: 'Boss'},
      {id: 'admin-2', role: 'admin', email: 'second@test.invalid', full_name: 'Second'},
      {id: 'staff-1', role: 'staff', email: 'staff@test.invalid', full_name: 'Staff'},
    ],
    Company: [
      {id: 'a', name: 'A Co', access_code: 'JOIN12345678', logo_url: 'https://cdn.test/a.png', boss_phone: '+14735550000'},
      {id: 'b', name: 'B Co', access_code: 'JOIN87654321'},
    ],
    Vehicle: [
      {id: 'bus-a', company_id: 'a', name: 'Bus A', driver_pin: '1234', entry_code: '9999', driver_name: 'Dana Driver', driver_email: 'dana@test.invalid',
        current_lat: 12.05, current_lng: -61.75, last_location_update: at(-30_000), tracking_active: true, status: 'on_trip', in_service: true, trail: [[1, 2]], vin: 'VIN123'},
      {id: 'bus-a2', company_id: 'a', name: 'Bus A2', in_service: false, status: 'offline'},
      {id: 'bus-b', company_id: 'b', name: 'Bus B', driver_name: 'Other Driver', current_lat: 12.1, current_lng: -61.7},
    ],
    KioskDevice: [
      {id: 'cam-a', company_id: 'a', vehicle_id: 'bus-a', kiosk_type: 'driver', status: 'active', paired: true, label: 'Driver tablet', pairing_code: 'SECRETPAIR1',
        last_seen: at(-MIN), helper_health: {support_available: true, support_transport: 'webrtc', battery: 80, charging: false, wifi_ssid: 'YardWifi-5G'}},
      {id: 'cam-a2', company_id: 'a', vehicle_id: 'bus-a2', kiosk_type: 'driver', status: 'active', paired: true, label: 'Driver tablet 2',
        helper_health: {support_available: true, support_transport: 'webrtc'}},
      {id: 'board-a', company_id: 'a', vehicle_id: 'bus-a', kiosk_type: 'bus_boarding', status: 'active', paired: true, helper_health: {support_available: true, support_transport: 'webrtc'}},
      {id: 'cam-b', company_id: 'b', vehicle_id: 'bus-b', kiosk_type: 'driver', status: 'active', paired: true, helper_health: {support_available: true, support_transport: 'webrtc'}},
    ],
    StaffCheckIn: [
      {id: 'c1', company_id: 'a', vehicle_id: 'bus-a', staff_name: 'Pat Passenger', card_tag: 'CARD-1', person_key: 'pk-1', staff_picture_url: 'https://x/p.jpg', status: 'boarded', boarded_at: at(-10 * MIN), created_date: at(-10 * MIN)},
      {id: 'c2', company_id: 'b', vehicle_id: 'bus-b', staff_name: 'Other Rider', person_key: 'pk-2', status: 'boarded', boarded_at: at(-5 * MIN), created_date: at(-5 * MIN)},
    ],
    DriverShift: [{id: 's1', company_id: 'a', vehicle_id: 'bus-a', driver_name: 'Dana Driver', driver_email: 'dana@test.invalid', started_at: at(-60 * MIN)}],
    Trip: [
      {id: 't1', company_id: 'a', vehicle_id: 'bus-a', vehicle_name: 'Bus A', job_type: 'airport_pickup', status: 'scheduled', scheduled_time: at(-20 * MIN),
        passenger_name: 'Guest Name', passenger_phone: '+1473555', pickup_name: 'Airport', pickup_address: '1 Home Road', dropoff_name: 'Hotel',
        dropoff_address: '2 Beach Road', client_name: 'Hotel Client', notes: 'gate code 4321', price: 50, pickup_signature_url: 'https://x/sig.png', driver_email: 'dana@test.invalid'},
      {id: 't2', company_id: 'a', vehicle_id: 'bus-a', job_type: 'transfer', status: 'scheduled', scheduled_time: at(90 * MIN), pickup_name: 'Hotel', dropoff_name: 'Town'},
      {id: 't3', company_id: 'b', vehicle_id: 'bus-b', job_type: 'transfer', status: 'on_the_way', scheduled_time: at(-5 * MIN), passenger_name: 'B Guest'},
    ],
    RideException: [{id: 'e1', company_id: 'a', vehicle_id: 'bus-a', kind: 'no_show', person_name: 'Pat Passenger', person_ref: 'email:pat@test.invalid', note: 'called twice', at: at(-15 * MIN)}],
    Fault: [
      {id: 'f1', company_id: 'a', vehicle_id: 'bus-a', title: 'Brake light', description: 'Driver said...', severity: 'high', status: 'open', reported_by: 'dana@test.invalid', photo_url: 'https://x/f.jpg'},
      {id: 'f2', company_id: 'b', vehicle_id: 'bus-b', title: 'B fault', severity: 'low', status: 'open'},
    ],
    MaintenanceSchedule: [{id: 'm1', company_id: 'a', vehicle_id: 'bus-a2', service_type: 'Oil change', status: 'overdue', assigned_mechanic_name: 'Mo'}],
    Inspection: [{id: 'i1', company_id: 'a', vehicle_id: 'bus-a', status: 'failed', date: at(-24 * 60 * MIN), driver_email: 'dana@test.invalid'}],
    AuditLog: [], TabletSupportSession: [], OfficeDisplay: [], OfficeDisplayPairing: [],
  };
  let sequence = 0;
  const entities = new Proxy({}, {get: (_, name) => ({
    filter: async (query = {}, sort, limit = 1000) => {
      let rows = (tables[name] || []).filter((r) => matches(r, query));
      if (sort) { const desc = sort.startsWith('-'), field = sort.replace(/^-/, ''); rows = [...rows].sort((a, b) => String(a[field] ?? '').localeCompare(String(b[field] ?? '')) * (desc ? -1 : 1)); }
      return structuredClone(rows.slice(0, limit));
    },
    list: async (sort, limit = 1000) => structuredClone((tables[name] || []).slice(0, limit)),
    get: async (id) => { const row = (tables[name] || []).find((r) => r.id === id); if (!row) throw Object.assign(new Error('missing'), {status: 404}); return structuredClone(row); },
    create: async (data) => { const row = {id: name + '-' + (++sequence), created_date: new Date().toISOString(), ...structuredClone(data)}; (tables[name] ||= []).push(row); return structuredClone(row); },
    update: async (id, data) => { const row = (tables[name] || []).find((r) => r.id === id); if (!row) throw new Error('missing'); Object.assign(row, structuredClone(data), {updated_date: new Date().toISOString()}); return structuredClone(row); },
    delete: async (id) => { tables[name] = (tables[name] || []).filter((r) => r.id !== id); },
  })});
  const c = {tables, as: 'admin-1', testSecrets: {...SECRETS}};
  c.auth = {me: async () => (c.as ? structuredClone(tables.User.find((u) => u.id === c.as)) : null)};
  c.asServiceRole = {entities};
  return c;
}

let c, fn;
const call = async (body, as) => {
  if (as !== undefined) c.as = as;
  const r = await fn(request(body));
  return {status: r.status, body: await r.json()};
};
const settings = (extra = {}) => ({name: 'Office TV', kind: 'window', company_ids: ['a'], layout: 'fleet', ...extra});
async function addDisplay(extra) { return (await call({action: 'save', settings: settings(extra)}, 'admin-1')).body.display; }
async function openWindow(id) { return (await call({action: 'window_open', display_id: id}, 'admin-1')).body.display_token; }
const feed = (token) => call({action: 'feed', display_token: token}, null);
const row = (id) => c.tables.OfficeDisplay.find((d) => d.id === id);

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(NOW);
  c = client();
  fn = load('officeDisplay', c).default;
});
afterEach(() => vi.useRealTimers());

describe('managing office displays', () => {
  it('is for administrators only', async () => {
    for (const action of ['list', 'save', 'window_open', 'pair_approve', 'camera_start', 'revoke']) {
      expect((await call({action, settings: settings(), display_id: 'x'}, 'staff-1')).status).toBe(403);
      expect((await call({action, settings: settings(), display_id: 'x'}, null)).status).toBe(401);
    }
    expect(c.tables.OfficeDisplay).toHaveLength(0);
  });

  it('setting displays up is a main admin\'s; another admin opens, blanks and lists them', async () => {
    const d = await addDisplay({});
    for (const action of ['save', 'delete', 'revoke', 'pair_approve']) {
      const r = await call({action, settings: settings(), display_id: d.id, code: '123456'}, 'admin-2');
      expect(r.status, action).toBe(403);
      expect(r.body.error, action).toBe('Only a main admin can do this');
    }
    expect(c.tables.OfficeDisplay).toHaveLength(1);
    expect((await call({action: 'list'}, 'admin-2')).status).toBe(200);
    expect((await call({action: 'blank', display_id: d.id, blanked: true}, 'admin-2')).status).toBe(200);
  });

  it('checks settings against real companies and their buses', async () => {
    expect((await call({action: 'save', settings: settings({company_ids: ['nope']})}, 'admin-1')).status).toBe(400);
    expect((await call({action: 'save', settings: settings({name: '  '})}, 'admin-1')).status).toBe(400);
    const d = await addDisplay({name: '<b>Office</b> TV', company_ids: ['a', 'ghost'], vehicle_ids: ['bus-a', 'bus-b'], layout: 'weird', text_size: 'huge', rotate: true, rotate_layouts: ['fleet', 'cameras']});
    expect(d.name).toBe('bOffice/b TV');
    expect(d.company_ids).toEqual(['a']);
    expect(d.vehicle_ids).toEqual(['bus-a']); // bus-b belongs to another company
    expect(d.layout).toBe('fleet');
    expect(d.text_size).toBe('large');
    // Cameras never rotate in; one layout left is no rotation.
    expect(d.rotate).toBe(false);
    expect(d.show_guest_names).toBe(false);
  });

  it('never shows a credential to the settings page', async () => {
    const d = await addDisplay();
    const token = await openWindow(d.id);
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(row(d.id).credential_hash).not.toBe(token);
    expect(JSON.stringify(c.tables)).not.toContain(token);
    const list = await call({action: 'list'}, 'admin-1');
    expect(JSON.stringify(list.body)).not.toMatch(/credential_hash|display_token/);
    expect(JSON.stringify(list.body)).not.toContain(row(d.id).credential_hash);
    expect(list.body.displays[0].connected).toBe(true);
  });
});

describe('a display credential', () => {
  it('reads only its feed, never administrator actions', async () => {
    const d = await addDisplay();
    const token = await openWindow(d.id);
    for (const action of ['list', 'save', 'delete', 'revoke', 'camera_start', 'window_open']) {
      const r = await call({action, display_token: token, display_id: d.id, settings: settings({company_ids: ['a', 'b']})}, null);
      expect(r.status).toBe(401);
    }
    expect(row(d.id).company_ids).toEqual(['a']);
    expect(c.tables.OfficeDisplay).toHaveLength(1);
  });

  it('is refused when unknown, closed, revoked, expired, or its administrator lost access', async () => {
    const bad = await feed('f'.repeat(64));
    expect(bad.status).toBe(401);
    expect(bad.body.code).toBe('access_ended');

    const d = await addDisplay();
    let token = await openWindow(d.id);
    expect((await feed(token)).status).toBe(200);
    await call({action: 'window_close', display_id: d.id}, 'admin-1');
    expect((await feed(token)).status).toBe(401);

    token = await openWindow(d.id);
    const older = token;
    token = await openWindow(d.id); // opening again replaces the old window's access
    expect((await feed(older)).status).toBe(401);
    expect((await feed(token)).status).toBe(200);

    await call({action: 'revoke', display_id: d.id}, 'admin-1');
    expect((await feed(token)).status).toBe(401);

    token = await openWindow(d.id);
    vi.setSystemTime(NOW + 2 * 60 * MIN + 1000);
    expect((await feed(token)).status).toBe(401);
    expect(row(d.id).credential_hash).toBeNull();

    vi.setSystemTime(NOW);
    token = await openWindow(d.id);
    c.tables.User.find((u) => u.id === 'admin-1').role = 'staff';
    const demoted = await feed(token);
    expect(demoted.status).toBe(401);
    expect(demoted.body.code).toBe('access_ended');
    expect(row(d.id).credential_hash).toBeNull();
  });

  it('is renewed only by the administrator who opened it, and closed on sign-out', async () => {
    const d = await addDisplay();
    const token = await openWindow(d.id);
    vi.setSystemTime(NOW + 100 * MIN);
    expect((await call({action: 'window_renew', display_id: d.id}, 'admin-2')).status).toBe(409);
    expect((await call({action: 'window_renew', display_id: d.id}, 'admin-1')).status).toBe(200);
    vi.setSystemTime(NOW + 130 * MIN);
    expect((await feed(token)).status).toBe(200);
    await call({action: 'window_close_all'}, 'admin-1');
    expect((await feed(token)).status).toBe(401);
  });
});

describe('what a display is sent', () => {
  it('only its companies and buses, without credentials or personal details', async () => {
    const d = await addDisplay({layout: 'fleet', rotate: true, rotate_layouts: ['fleet', 'dispatch', 'maintenance']});
    const r = await feed(await openWindow(d.id));
    expect(r.status).toBe(200);
    const text = JSON.stringify(r.body);
    expect(r.body.vehicles.map((v) => v.id).sort()).toEqual(['bus-a', 'bus-a2']);
    for (const secret of ['1234', '9999', 'VIN123', 'SECRETPAIR1', 'JOIN12345678', '+14735550000', 'YardWifi-5G', 'dana@test.invalid',
      '+1473555', '1 Home Road', '2 Beach Road', 'gate code', 'sig.png', 'Guest Name', 'Pat Passenger', 'CARD-1', 'pk-1', 'p.jpg',
      'email:pat@test.invalid', 'called twice', 'Bus B', 'B Guest', 'B fault', 'Other Rider', 'Driver said', 'f.jpg', 'Mo"']) {
      expect(text, secret).not.toContain(secret);
    }
    expect(r.body.vehicles[0].driver_name).toBe('Dana Driver');
    expect(r.body.jobs.map((j) => j.id)).toEqual(['t1', 't2']);
    expect(r.body.jobs[0].client_name).toBe('Hotel Client');
    expect(r.body.jobs[0].guest_name).toBe('');
    // Only how many are on each bus, never who.
    expect(r.body.on_board).toEqual({'bus-a': 1});
    expect(r.body.boardings).toBeUndefined();
    expect(r.body.maintenance.faults.map((f) => f.id)).toEqual(['f1']);
    expect(r.body.maintenance.unavailable.map((v) => v.id)).toEqual(['bus-a2']);
    expect(r.body.companies).toEqual([{id: 'a', name: 'A Co', logo_url: 'https://cdn.test/a.png'}]);
  });

  it('states facts, not forecasts', async () => {
    const d = await addDisplay({layout: 'dispatch'});
    const r = await feed(await openWindow(d.id));
    const [late, later] = r.body.jobs;
    expect(late.past_time_not_started).toBe(true);
    expect(later.past_time_not_started).toBe(false);
    expect(JSON.stringify(r.body)).not.toMatch(/eta|delay_minutes|occupancy|predicted/i);
  });

  it('adds names only when an administrator turned them on', async () => {
    const d = await addDisplay({layout: 'dispatch', show_driver_names: false, show_client_names: false, show_guest_names: true});
    const r = await feed(await openWindow(d.id));
    const text = JSON.stringify(r.body);
    expect(text).not.toContain('Dana Driver');
    expect(text).not.toContain('Hotel Client');
    expect(r.body.jobs[0].guest_name).toBe('Guest Name');
    expect(r.body.exceptions[0].person).toBe('Pat Passenger');
    expect(text).not.toContain('+1473555');
  });

  it('limited to some buses, leaves the others out', async () => {
    const d = await addDisplay({vehicle_ids: ['bus-a2'], layout: 'maintenance'});
    const r = await feed(await openWindow(d.id));
    expect(r.body.vehicles.map((v) => v.id)).toEqual(['bus-a2']);
    expect(r.body.maintenance.faults).toEqual([]);
    expect(r.body.maintenance.due.map((m) => m.id)).toEqual(['m1']);
  });

  it('sends nothing to a blanked screen', async () => {
    const d = await addDisplay();
    const token = await openWindow(d.id);
    await call({action: 'blank', display_id: d.id, blanked: true}, 'admin-1');
    const r = await feed(token);
    expect(r.body.blanked).toBe(true);
    expect(r.body.vehicles).toBeUndefined();
    expect(JSON.stringify(r.body)).not.toContain('Bus A');
  });

  it('marks a part unavailable instead of failing the whole screen', async () => {
    const d = await addDisplay({layout: 'dispatch'});
    const token = await openWindow(d.id);
    const entities = c.asServiceRole.entities;
    c.asServiceRole = {entities: new Proxy({}, {get: (_, name) => name === 'Trip' ? {...entities.Trip, filter: async () => { throw new Error('down'); }} : entities[name]})};
    const r = await feed(token);
    expect(r.status).toBe(200);
    expect(r.body.unavailable).toContain('jobs');
    expect(r.body.jobs).toEqual([]);
  });
});

describe('pairing another screen', () => {
  const pair = () => call({action: 'pair_start'}, null);
  it('uses a short-lived single-use code an administrator approves', async () => {
    const d = await addDisplay({kind: 'paired', name: 'Lobby TV'});
    expect(d.kind).toBe('paired');
    const start = await pair();
    expect(start.body.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(JSON.stringify(c.tables.OfficeDisplayPairing)).not.toContain(start.body.code);
    expect(JSON.stringify(c.tables.OfficeDisplayPairing)).not.toContain(start.body.poll_secret);
    const poll = () => call({action: 'pair_poll', poll_secret: start.body.poll_secret}, null);
    expect((await poll()).body.status).toBe('waiting');

    expect((await call({action: 'pair_approve', display_id: d.id, code: 'ZZZZZZ'}, 'admin-1')).status).toBe(404);
    expect((await call({action: 'pair_approve', display_id: d.id, code: start.body.code}, 'staff-1')).status).toBe(403);
    const ok = await call({action: 'pair_approve', display_id: d.id, code: start.body.code.toLowerCase().split('').join(' ')}, 'admin-1');
    expect(ok.status).toBe(200);
    const got = await poll();
    expect(got.body.status).toBe('paired');
    expect(got.body.display_token).toMatch(/^[a-f0-9]{64}$/);
    expect((await feed(got.body.display_token)).status).toBe(200);
    // Single use: the code can't be approved again or collected twice.
    expect((await poll()).status).toBe(410);
    expect((await call({action: 'pair_approve', display_id: d.id, code: start.body.code}, 'admin-1')).status).toBe(404);
    // Revoked from Office displays: the screen loses access.
    await call({action: 'revoke', display_id: d.id}, 'admin-1');
    expect((await feed(got.body.display_token)).status).toBe(401);
  });

  it('keeps a paired screen signed in for 30 days after each update once half is gone, but not past revoking', async () => {
    const d = await addDisplay({kind: 'paired', name: 'Lobby TV'});
    const start = await pair();
    await call({action: 'pair_approve', display_id: d.id, code: start.body.code}, 'admin-1');
    const token = (await call({action: 'pair_poll', poll_secret: start.body.poll_secret}, null)).body.display_token;
    const DAY = 24 * 60 * MIN;
    const first = Date.parse(row(d.id).credential_expires_at);
    expect(first).toBe(NOW + 30 * DAY);
    vi.setSystemTime(NOW + 10 * DAY); // more than half left: nothing changes
    expect((await feed(token)).status).toBe(200);
    expect(Date.parse(row(d.id).credential_expires_at)).toBe(first);
    vi.setSystemTime(NOW + 20 * DAY); // less than half left: renewed to a full 30 days
    const renewed = await feed(token);
    expect(renewed.status).toBe(200);
    expect(Date.parse(renewed.body.access_until)).toBe(NOW + 50 * DAY);
    expect(Date.parse(row(d.id).credential_expires_at)).toBe(NOW + 50 * DAY);
    vi.setSystemTime(NOW + 60 * DAY); // a screen that was off for a month is not revived
    await call({action: 'revoke', display_id: d.id}, 'admin-1');
    expect((await feed(token)).status).toBe(401);
  });

  it('refuses expired codes and a monitor-on-this-computer display', async () => {
    const w = await addDisplay();
    const p = await addDisplay({kind: 'paired'});
    const start = await pair();
    expect((await call({action: 'pair_approve', display_id: w.id, code: start.body.code}, 'admin-1')).status).toBe(409);
    vi.setSystemTime(NOW + 11 * MIN);
    expect((await call({action: 'pair_approve', display_id: p.id, code: start.body.code}, 'admin-1')).status).toBe(404);
    expect((await call({action: 'pair_poll', poll_secret: start.body.poll_secret}, null)).status).toBe(410);
    expect((await call({action: 'window_open', display_id: p.id}, 'admin-1')).status).toBe(409);
  });

  it('limits how many codes one network can ask for', async () => {
    for (let i = 0; i < 10; i++) expect((await pair()).status).toBe(200);
    expect((await pair()).status).toBe(429);
  });

  it('re-pairing replaces the old screen', async () => {
    const d = await addDisplay({kind: 'paired'});
    const tokens = [];
    for (let i = 0; i < 2; i++) {
      const s = await pair();
      await call({action: 'pair_approve', display_id: d.id, code: s.body.code}, 'admin-1');
      tokens.push((await call({action: 'pair_poll', poll_secret: s.body.poll_secret}, null)).body.display_token);
    }
    expect((await feed(tokens[0])).status).toBe(401);
    expect((await feed(tokens[1])).status).toBe(200);
  });
});

describe('cameras on a display', () => {
  async function cameraDisplay(extra) {
    const d = await addDisplay({layout: 'cameras', camera_device_ids: ['cam-a', 'board-a', 'cam-b'], ...extra});
    return {d, token: await openWindow(d.id)};
  }
  const sessions = () => c.tables.TabletSupportSession;

  it('starts only on an explicit administrator action, for chosen driver tablets in scope', async () => {
    const {d, token} = await cameraDisplay();
    // A boarding tablet's QR camera is never offered; cam-b is another company's.
    expect(row(d.id).camera_device_ids).toEqual(['cam-a']);
    expect(sessions()).toHaveLength(0);
    expect((await feed(token)).body.cameras).toEqual([]);
    // Asking for a camera that isn't chosen for this display starts nothing.
    expect((await call({action: 'camera_start', display_id: d.id, device_ids: ['cam-b', 'board-a']}, 'admin-1')).status).toBe(400);
    expect(sessions()).toHaveLength(0);
    const r = await call({action: 'camera_start', display_id: d.id}, 'admin-1');
    expect(r.status).toBe(200);
    expect(r.body.results).toEqual([expect.objectContaining({device_id: 'cam-a', ok: true})]);
    expect(sessions()).toHaveLength(1);
    const s = sessions()[0];
    expect(s).toMatchObject({device_id: 'cam-a', capability: 'camera_back', display_id: d.id, requested_by: 'admin-1', state: 'requested'});
    expect(Date.parse(s.expires_at) - NOW).toBe(10 * MIN); // a lease the display renews while it polls
    expect(c.tables.AuditLog.some((a) => /camera view requested/.test(a.summary))).toBe(true);
    // The display itself cannot start one.
    expect((await call({action: 'camera_start', display_token: token, display_id: d.id}, null)).status).toBe(401);
  });

  it('is watched only by its own display, once, and ends at ten minutes', async () => {
    const {d, token} = await cameraDisplay();
    const other = await cameraDisplay({name: 'Other'});
    await call({action: 'camera_start', display_id: d.id}, 'admin-1');
    const s = sessions()[0];
    expect((await call({action: 'camera_viewer', display_token: token, session_id: s.id}, null)).status).toBe(409); // tablet hasn't offered
    Object.assign(s, {offer_sdp: OFFER, state: 'connecting'});
    expect((await call({action: 'camera_viewer', display_token: other.token, session_id: s.id}, null)).status).toBe(410);
    const v = await call({action: 'camera_viewer', display_token: token, session_id: s.id}, null);
    expect(v.status).toBe(200);
    expect(v.body.sdp).toBe(OFFER);
    expect((await call({action: 'camera_answer', display_token: token, session_id: s.id, sdp: ANSWER}, null)).status).toBe(200);
    // A reload or reconnect never resumes it.
    expect((await call({action: 'camera_viewer', display_token: token, session_id: s.id}, null)).status).toBe(410);
    expect(s.state).toBe('ended');
    expect(s.offer_sdp).toBe('');
  });

  it('expires on the server even if the screen keeps asking', async () => {
    const {d, token} = await cameraDisplay();
    await call({action: 'camera_start', display_id: d.id}, 'admin-1');
    const s = sessions()[0];
    Object.assign(s, {offer_sdp: OFFER, state: 'connecting'});
    vi.setSystemTime(NOW + 10 * MIN + 1);
    const status = await call({action: 'camera_status', display_token: token}, null);
    expect(status.body.cameras[0].state).toBe('expired');
    expect((await call({action: 'camera_viewer', display_token: token, session_id: s.id}, null)).status).toBe(410);
    expect(s.state).toBe('expired');
  });

  it('keeps going while the display keeps polling, and lapses when it goes quiet', async () => {
    const {d, token} = await cameraDisplay();
    await call({action: 'camera_start', display_id: d.id}, 'admin-1');
    const s = sessions()[0];
    Object.assign(s, {offer_sdp: OFFER, state: 'active'});
    for (const m of [4, 8, 12, 16, 20]) { // well past the old 10 minute stop
      vi.setSystemTime(NOW + m * MIN);
      expect((await call({action: 'camera_status', display_token: token}, null)).body.cameras[0].state).toBe('active');
    }
    expect(Date.parse(s.expires_at)).toBeLessThanOrEqual(NOW + 30 * MIN);
    vi.setSystemTime(NOW + 31 * MIN); // the display went quiet for more than the lease
    expect((await call({action: 'camera_status', display_token: token}, null)).body.cameras[0].state).toBe('expired');
  });

  it('stops when the screen is blanked, revoked, closed or its layout changes', async () => {
    for (const stop of [
      (d) => call({action: 'blank', display_id: d.id, blanked: true}, 'admin-1'),
      (d) => call({action: 'revoke', display_id: d.id}, 'admin-1'),
      (d) => call({action: 'window_close', display_id: d.id}, 'admin-1'),
      (d) => call({action: 'save', display_id: d.id, settings: settings({layout: 'fleet'})}, 'admin-1'),
      (d, token) => call({action: 'camera_end', display_token: token, reason: 'closed'}, null),
    ]) {
      const {d, token} = await cameraDisplay();
      await call({action: 'camera_start', display_id: d.id}, 'admin-1');
      const s = sessions().at(-1);
      expect(s.state).toBe('requested');
      await stop(d, token);
      expect(s.state).toBe('ended');
      expect(s.ended_at).toBeTruthy();
    }
  });

  it('ends when the tablet or the administrator who started it loses access', async () => {
    const {d, token} = await cameraDisplay();
    await call({action: 'camera_start', display_id: d.id}, 'admin-2');
    const s = sessions()[0];
    Object.assign(s, {offer_sdp: OFFER, state: 'connecting'});
    c.tables.User.find((u) => u.id === 'admin-2').role = 'staff';
    expect((await call({action: 'camera_viewer', display_token: token, session_id: s.id}, null)).status).toBe(410);
    expect(s.state).toBe('ended');
  });

  it('refuses a camera someone is already viewing', async () => {
    const {d} = await cameraDisplay();
    c.tables.TabletSupportSession.push({id: 'busy-session', device_id: 'cam-a', state: 'active', expires_at: at(5 * MIN)});
    c.tables.KioskDevice.find((k) => k.id === 'cam-a').support_request = {id: 'busy-session', expires_at: at(5 * MIN)};
    const r = await call({action: 'camera_start', display_id: d.id}, 'admin-1');
    expect(r.body.results.find((x) => x.device_id === 'cam-a')).toMatchObject({ok: false, error: 'Someone is already viewing this camera'});
  });
});

describe('the iPad remote and the McSween TV app', () => {
  it('Next and Back step through the screens, skipping cameras when none are chosen', async () => {
    const d = await addDisplay({layout: 'fleet', rotate: true, rotate_layouts: ['fleet', 'dispatch']});
    let r = await call({action: 'command', display_id: d.id, command: 'next'}, 'admin-2');
    expect(r.status).toBe(200);
    expect(row(d.id).layout).toBe('calendar');
    expect(row(d.id).rotate).toBe(false);
    r = await call({action: 'command', display_id: d.id, command: 'previous'}, 'admin-1');
    r = await call({action: 'command', display_id: d.id, command: 'previous'}, 'admin-1');
    expect(row(d.id).layout).toBe('briefing'); // the first screen
    r = await call({action: 'command', display_id: d.id, command: 'previous'}, 'admin-1');
    expect(row(d.id).layout).toBe('todo'); // wraps round, no cameras chosen
    expect(c.tables.AuditLog.some((a) => /showing todo/.test(a.summary))).toBe(true);
  });

  it('refresh and front reach the screen once, and only for a short while', async () => {
    const d = await addDisplay();
    const token = await openWindow(d.id);
    const r = await call({action: 'command', display_id: d.id, command: 'front'}, 'admin-1');
    expect(r.status).toBe(200);
    const sent = (await feed(token)).body.display.remote_command;
    expect(sent).toMatchObject({name: 'front'});
    expect(sent.id).toMatch(/^[0-9a-f-]{36}$/);
    const small = await call({action: 'remote', display_token: token}, null);
    expect(small.status).toBe(200);
    expect(small.body.command.id).toBe(sent.id);
    expect(Object.keys(small.body).sort()).toEqual(['blanked', 'command', 'keys', 'next_remote_ms', 'overlay']);
    vi.setSystemTime(NOW + 3 * MIN);
    expect((await call({action: 'remote', display_token: token}, null)).body.command).toBeNull();
    expect((await feed(token)).body.display.remote_command).toBeNull();
  });

  it('commands are for administrators; a screen can only read its own', async () => {
    const d = await addDisplay();
    const token = await openWindow(d.id);
    expect((await call({action: 'command', display_id: d.id, command: 'refresh'}, 'staff-1')).status).toBe(403);
    expect((await call({action: 'command', display_id: d.id, command: 'refresh'}, null)).status).toBe(401);
    expect((await call({action: 'command', display_token: token, display_id: d.id, command: 'refresh'}, null)).status).toBe(401);
    expect((await call({action: 'command', display_id: d.id, command: 'reboot'}, 'admin-1')).status).toBe(400);
    expect((await call({action: 'remote', display_token: 'f'.repeat(64)}, null)).status).toBe(401);
    expect(row(d.id).remote_command).toBeUndefined();
  });
});

describe('nudging a screen to check now (live channel)', () => {
  const listen = () => {
    const pokes = [];
    const base = budgetFetchFixture(c);
    c.atomicFetch = async (url, init) => {
      if (String(url).includes('/realtime/')) { pokes.push({url: String(url), init, body: JSON.parse(init.body)}); return new Response('', {status: 202}); }
      return base(url, init);
    };
    fn = load('officeDisplay', c).default;
    return pokes;
  };
  const expectedChannel = (d) => 'office-tv-' + digest('office-tv-poke:' + row(d.id).credential_hash).slice(0, 40);

  it('a screen learns its own channel from its feed, and it changes when the screen is set up again', async () => {
    const d = await addDisplay();
    const token = await openWindow(d.id);
    const first = (await feed(token)).body.poke_channel;
    expect(first).toBe(expectedChannel(d));
    expect(first).toMatch(/^office-tv-[a-f0-9]{40}$/);
    expect(first).not.toContain(row(d.id).credential_hash.slice(0, 12));
    const again = await openWindow(d.id);
    expect((await feed(again)).body.poke_channel).not.toBe(first);
    // Admins' lists never carry it.
    expect(JSON.stringify((await call({action: 'list'}, 'admin-1')).body)).not.toContain('office-tv-');
  });

  it('every change from the iPad nudges that screen once, with nothing in the nudge', async () => {
    const pokes = listen();
    const d = await addDisplay();
    const token = await openWindow(d.id);
    pokes.length = 0;
    const channel = expectedChannel(d);
    for (const body of [{action: 'show', layout: 'dispatch'}, {action: 'command', command: 'next'}, {action: 'command', command: 'home'}, {action: 'blank', blanked: true}]) {
      expect((await call({...body, display_id: d.id}, 'admin-1')).status).toBe(200);
    }
    expect(pokes).toHaveLength(4);
    for (const p of pokes) {
      expect(p.url).toBe('https://example.supabase.co/realtime/v1/api/broadcast');
      expect(p.init.headers.apikey).toBe('sb_secret_synthetic-test-key-never-real');
      expect(p.body).toEqual({messages: [{topic: channel, event: 'check', payload: {}, private: false}]});
    }
    expect(row(d.id).remote_command).toMatchObject({name: 'home'});
    expect(c.tables.AuditLog.some((a) => /home screen/.test(a.summary))).toBe(true);
    // Notes reach every screen; reading the list nudges nobody.
    pokes.length = 0;
    await call({action: 'notes_add', kind: 'note', text: 'Bus 4 in for service'}, 'admin-1');
    expect(pokes).toHaveLength(1);
    await call({action: 'list'}, 'admin-1');
    await call({action: 'notes_list'}, 'admin-1');
    expect(pokes).toHaveLength(1);
    // Revoking nudges the old screen so it learns straight away.
    await call({action: 'revoke', display_id: d.id}, 'admin-1');
    expect(pokes.at(-1).body.messages[0].topic).toBe(channel);
    expect((await feed(token)).status).toBe(401);
  });

  it('a nudge that fails changes nothing, and a screen that was never set up is not nudged', async () => {
    const base = budgetFetchFixture(c);
    c.atomicFetch = async (url, init) => (String(url).includes('/realtime/') ? Promise.reject(new Error('offline')) : base(url, init));
    fn = load('officeDisplay', c).default;
    const d = await addDisplay();
    expect((await call({action: 'show', display_id: d.id, layout: 'clock'}, 'admin-1')).status).toBe(200);
    await openWindow(d.id);
    expect((await call({action: 'command', display_id: d.id, command: 'refresh'}, 'admin-1')).status).toBe(200);
    expect(row(d.id).remote_command).toMatchObject({name: 'refresh'});
  });

  it('an airport board goes on the TV only if it is one of ours', async () => {
    const d = await addDisplay();
    const token = await openWindow(d.id);
    expect((await call({action: 'command', display_id: d.id, command: 'web', board: 'https://evil.example'}, 'admin-1')).status).toBe(400);
    expect((await call({action: 'command', display_id: d.id, command: 'web'}, 'admin-1')).status).toBe(400);
    expect((await call({action: 'command', display_id: d.id, command: 'web', board: 'fr24'}, 'admin-1')).status).toBe(200);
    expect((await call({action: 'remote', display_token: token}, null)).body.command).toMatchObject({name: 'web', board: 'fr24'});
  });

  it('the TV app asks every 4 s while in the background', async () => {
    const d = await addDisplay();
    const token = await openWindow(d.id);
    expect((await call({action: 'remote', display_token: token}, null)).body.next_remote_ms).toBe(4000);
  });
});

describe('the wall iPad remote', () => {
  const pairWall = async (d) => {
    const start = await call({action: 'remote_pair_start'}, null);
    expect(start.body.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    // A screen's code never pairs a remote, and a remote's never pairs a screen.
    expect([404, 409]).toContain((await call({action: 'pair_approve', display_id: d.id, code: start.body.code}, 'admin-1')).status);
    expect((await call({action: 'remote_pair_approve', display_id: d.id, code: start.body.code}, 'admin-2')).status).toBe(403);
    expect((await call({action: 'remote_pair_approve', display_id: d.id, code: start.body.code}, 'admin-1')).status).toBe(200);
    const got = await call({action: 'remote_pair_poll', poll_secret: start.body.poll_secret}, null);
    expect(got.body.status).toBe('paired');
    expect(got.body.remote_token).toMatch(/^[a-f0-9]{64}$/);
    expect((await call({action: 'remote_pair_poll', poll_secret: start.body.poll_secret}, null)).status).toBe(410);
    return got.body.remote_token;
  };
  const wall = (token, body) => call({...body, remote_token: token}, null);

  it('pairs with a code; it controls only its own screen, never settings, other screens or cameras', async () => {
    const d = await addDisplay({kind: 'paired', name: 'Lobby TV', camera_device_ids: ['k1']});
    const other = await addDisplay({name: 'Back office'});
    const token = await pairWall(d);
    expect(JSON.stringify(c.tables.OfficeDisplay)).not.toContain(token);
    expect((await call({action: 'list'}, 'admin-1')).body.displays.find((x) => x.id === d.id).wall_remote).toMatchObject({paired_at: expect.any(String)});

    const state = await wall(token, {action: 'wall_state'});
    expect(state.status).toBe(200);
    expect(state.body.display).toMatchObject({id: d.id, name: 'Lobby TV'});
    expect(state.body.poke_channel).toMatch(/^office-tv-[a-f0-9]{40}$/);
    expect(JSON.stringify(state.body)).not.toMatch(/credential|remote_issued|company_ids|camera/);

    expect((await wall(token, {action: 'show', layout: 'calendar'})).status).toBe(200);
    expect(row(d.id).layout).toBe('calendar');
    // display_id is ignored: always its own screen.
    expect((await wall(token, {action: 'show', layout: 'staff', display_id: other.id})).status).toBe(200);
    expect(row(other.id).layout).not.toBe('staff');
    expect(row(d.id).layout).toBe('staff');
    expect((await wall(token, {action: 'show', layout: 'cameras'})).status).toBe(403);
    for (const action of ['list', 'save', 'delete', 'revoke', 'pair_approve', 'camera_start', 'remote_pair_approve', 'remote_revoke', 'window_open', 'notes_list']) {
      expect((await wall(token, {action, display_id: d.id, settings: {name: 'x'}})).status, action).toBe(403);
    }
    expect(row(d.id).name).toBe('Lobby TV');
    // Admins never use wall_state.
    expect((await call({action: 'wall_state', display_id: d.id}, 'admin-1')).status).toBe(400);
    expect(c.tables.AuditLog.some((a) => a.actor_name === 'Wall remote' && /showing staff/.test(a.summary))).toBe(true);
  });

  it('adds and removes notes and to-dos, sets which screens take turns, and puts a message up', async () => {
    const d = await addDisplay();
    const token = await pairWall(d);
    const added = await wall(token, {action: 'notes_add', kind: 'todo', text: 'Wash bus 3'});
    expect(added.status).toBe(200);
    expect(added.body.note).toMatchObject({kind: 'todo', text: 'Wash bus 3', created_by_name: 'Wall remote'});
    expect((await wall(token, {action: 'notes_update', note_id: added.body.note.id, done: true})).body.note.done).toBe(true);
    expect((await wall(token, {action: 'wall_state'})).body.notes.map((n) => n.text)).toContain('Wash bus 3');
    expect((await wall(token, {action: 'notes_delete', note_id: added.body.note.id})).status).toBe(200);

    expect((await wall(token, {action: 'rotation', layouts: ['calendar']})).status).toBe(400);
    expect((await wall(token, {action: 'rotation', layouts: ['calendar', 'pickups', 'cameras', 'staff'], seconds: 45})).status).toBe(200);
    expect(row(d.id)).toMatchObject({rotate: true, rotate_layouts: ['calendar', 'pickups', 'staff'], rotate_seconds: 45, auto_on: false});
    expect((await wall(token, {action: 'rotation', on: false})).status).toBe(200);
    expect(row(d.id).rotate).toBe(false);

    expect((await wall(token, {action: 'message', text: '  '})).status).toBe(400);
    const m = await wall(token, {action: 'message', text: 'Bus 4 is <b>late</b> 20 min', minutes: 5});
    expect(m.status).toBe(200);
    const token2 = await openWindow(d.id);
    const shown = (await feed(token2)).body.display.message;
    expect(shown.text).toBe('Bus 4 is b late /b 20 min');
    expect(Date.parse(shown.until)).toBe(NOW + 5 * MIN);
    vi.setSystemTime(NOW + 6 * MIN);
    expect((await feed(token2)).body.display.message).toBeNull();
    vi.setSystemTime(NOW);
    await wall(token, {action: 'message', text: 'Meeting at 3'});
    expect((await wall(token, {action: 'message', clear: true})).status).toBe(200);
    expect((await feed(token2)).body.display.message).toBeNull();
  });

  it('stops working when removed, when re-paired, or when the admin who paired it is no longer one', async () => {
    const d = await addDisplay({kind: 'paired'});
    let token = await pairWall(d);
    expect((await call({action: 'remote_revoke', display_id: d.id}, 'admin-1')).status).toBe(200);
    expect((await wall(token, {action: 'wall_state'})).status).toBe(401);
    token = await pairWall(d);
    const older = token;
    token = await pairWall(d);
    expect((await wall(older, {action: 'wall_state'})).status).toBe(401);
    expect((await wall(token, {action: 'wall_state'})).status).toBe(200);
    c.tables.User.find((u) => u.id === 'admin-1').role = 'user';
    expect((await wall(token, {action: 'wall_state'})).status).toBe(401);
    expect(row(d.id).remote_credential_hash).toBeNull();
    expect((await wall('f'.repeat(64), {action: 'wall_state'})).status).toBe(401);
    expect((await wall('nope', {action: 'wall_state'})).status).toBe(401);
  });

  it('is nudged when something changes, on its own channel', async () => {
    const pokes = [];
    const base = budgetFetchFixture(c);
    c.atomicFetch = async (url, init) => (String(url).includes('/realtime/') ? (pokes.push(JSON.parse(init.body)), new Response('', {status: 202})) : base(url, init));
    fn = load('officeDisplay', c).default;
    const d = await addDisplay({kind: 'paired'});
    const token = await pairWall(d);
    const channel = (await wall(token, {action: 'wall_state'})).body.poke_channel;
    pokes.length = 0;
    await wall(token, {action: 'wall_state'});
    expect(pokes).toHaveLength(0); // just looking nudges nobody
    await call({action: 'show', display_id: d.id, layout: 'clock'}, 'admin-1');
    expect(pokes.flatMap((p) => p.messages.map((m) => m.topic))).toContain(channel);
  });
});

describe('office hours, the pickups board and alerts', () => {
  // NOW is Sunday 1 November 2026, 12:00 in Grenada.
  it('outside office hours the screen shows nothing until they start, and can be turned on by hand', async () => {
    const d = await addDisplay();
    await call({action: 'save', display_id: d.id, settings: {...settings(), office_hours: {on: true, days: [1, 2, 3, 4, 5], start: '07:00', end: '17:00'}}}, 'admin-1');
    const token = await openWindow(d.id);
    let f = (await feed(token)).body;
    expect(f.blanked).toBe(true);
    expect(f.asleep.until).toBe('2026-11-02T11:00:00.000Z'); // Monday 07:00 Grenada
    expect(f.vehicles).toBeUndefined();
    await call({action: 'blank', display_id: d.id, blanked: false}, 'admin-1');
    f = (await feed(token)).body;
    expect(JSON.stringify(f).slice(0, 300)).toContain('"blanked":false');
    expect(f.vehicles).toBeDefined();
    // (A monitor window's access lasts 2 hours, so it's opened again each time.)
    vi.setSystemTime(Date.parse('2026-11-02T12:00:00.000Z')); // Monday 08:00: in hours
    expect((await feed(await openWindow(d.id))).body.blanked).toBe(false);
    vi.setSystemTime(Date.parse('2026-11-02T21:30:00.000Z')); // Monday 17:30: off again
    expect((await feed(await openWindow(d.id))).body.asleep.until).toBe('2026-11-03T11:00:00.000Z');
  });

  it('the pickups board lists the next jobs and shift pickups, with no addresses or passenger details', async () => {
    const d = await addDisplay({layout: 'pickups'});
    const token = await openWindow(d.id);
    const f = (await feed(token)).body;
    expect(Array.isArray(f.pickups)).toBe(true);
    expect(f.pickups.map((p) => p.id)).toEqual(expect.arrayContaining(['job:t1', 'job:t2']));
    const t1 = f.pickups.find((p) => p.id === 'job:t1');
    expect(t1).toMatchObject({kind: 'job', bus: 'Bus A', detail: 'Airport', late: true});
    expect(JSON.stringify(f.pickups)).not.toMatch(/Home Road|Beach Road|\+1473|gate code|Guest Name|sig\.png/);
  });

  it('alerts count overdue maintenance and failed inspections by bus', async () => {
    const d = await addDisplay({layout: 'clock'});
    const token = await openWindow(d.id);
    const a = (await feed(token)).body.alerts;
    expect(a.maintenance_overdue_count).toBe(1);
    expect(a.inspections_failed_count).toBe(1);
  });
});

describe('office tools from the wall iPad', () => {
  const pairWall = async (d) => {
    const start = await call({action: 'remote_pair_start'}, null);
    await call({action: 'remote_pair_approve', display_id: d.id, code: start.body.code}, 'admin-1');
    return (await call({action: 'remote_pair_poll', poll_secret: start.body.poll_secret}, null)).body.remote_token;
  };
  const wall = (token, body) => call({...body, remote_token: token}, null);
  beforeEach(() => {
    c.tables.Driver = [
      {id: 'dr-a', company_id: 'a', full_name: 'Dana Driver', email: 'dana@test.invalid', phone: '+1 473 555 0101', username: 'dana', nfc_card_uid: 'NFC1'},
      {id: 'dr-a2', company_id: 'a', full_name: 'Eli Driver', email: 'eli@test.invalid', phone: '+1 473 555 0102'},
      {id: 'dr-b', company_id: 'b', full_name: 'Other Driver', email: 'o@test.invalid', phone: '+1 473 555 0199'},
    ];
    c.tables.GroupMessage = [];
    c.tables.FuelEntry = [];
    c.tables.Part = [
      {id: 'part-1', company_id: 'a', part_name: 'Brake pads', quantity_in_stock: 5, min_stock: 2, unit_price: 80, bin_location: 'B2'},
      {id: 'part-2', part_name: 'Oil filter', quantity_in_stock: 1},
      {id: 'part-b', company_id: 'b', part_name: 'Other company part', quantity_in_stock: 9},
    ];
    c.tables.PartUse = [];
  });

  it('shows buses, today\'s jobs, late buses with the driver\'s phone, and nothing from other companies', async () => {
    const d = await addDisplay();
    const token = await pairWall(d);
    const s = (await wall(token, {action: 'wall_state'})).body;
    expect(s.buses.map((b) => b.id).sort()).toEqual(['bus-a', 'bus-a2']);
    expect(s.buses.find((b) => b.id === 'bus-a')).toMatchObject({driver_name: 'Dana Driver', driver_phone: '+1 473 555 0101', shift_started_at: expect.any(String)});
    expect(s.late.map((j) => j.id)).toEqual(['t1']);
    expect(s.late[0]).toMatchObject({minutes_late: 20, bus: 'Bus A', driver_phone: '+1 473 555 0101'});
    expect(s.jobs.map((j) => j.id)).toEqual(['t1', 't2']);
    expect(s.assign.drivers.map((x) => x.id).sort()).toEqual(['dr-a', 'dr-a2']);
    const text = JSON.stringify(s);
    for (const secret of ['Other Driver', '0199', 'bus-b', 'NFC1', '1 Home Road', 'gate code', '+1473555', 'VIN123', '1234', '9999', 'credential']) expect(text, secret).not.toContain(secret);
  });

  it('messages one bus or every bus in its companies, on the drivers\' dispatch chat', async () => {
    const d = await addDisplay();
    const token = await pairWall(d);
    expect((await wall(token, {action: 'drivers_message', text: '  '})).status).toBe(400);
    expect((await wall(token, {action: 'drivers_message', text: 'Use the back road', vehicle_id: 'bus-b'})).status).toBe(404);
    expect((await wall(token, {action: 'drivers_message', text: 'Road closed at <b>Grand Anse</b>'})).body.sent).toBe(1); // bus-a2 is out of service
    expect(c.tables.GroupMessage).toHaveLength(1);
    expect(c.tables.GroupMessage[0]).toMatchObject({vehicle_id: 'bus-a', channel: 'dispatch', sender_role: 'admin', sender_name: 'Office', text: 'Road closed at b Grand Anse /b', company_id: 'a'});
  });

  it('assigns a bus and driver of the job\'s own company, marks jobs done, and never touches other companies', async () => {
    const d = await addDisplay();
    const token = await pairWall(d);
    expect((await wall(token, {action: 'job_assign', trip_id: 't2', driver_id: 'dr-a2'})).status).toBe(200);
    expect(c.tables.Trip.find((t) => t.id === 't2')).toMatchObject({driver_name: 'Eli Driver', driver_email: 'eli@test.invalid'});
    expect((await wall(token, {action: 'job_assign', trip_id: 't2', driver_id: 'dr-b'})).status).toBe(400);
    expect((await wall(token, {action: 'job_assign', trip_id: 't2', vehicle_id: 'bus-b'})).status).toBe(400);
    expect((await wall(token, {action: 'job_assign', trip_id: 't3', driver_id: 'dr-a'})).status).toBe(404);
    expect((await wall(token, {action: 'job_done', trip_id: 't3'})).status).toBe(404);
    expect((await wall(token, {action: 'job_done', trip_id: 't1'})).status).toBe(200);
    expect(c.tables.Trip.find((t) => t.id === 't1')).toMatchObject({status: 'completed', completed_at: expect.any(String)});
    expect((await wall(token, {action: 'job_done', trip_id: 't1'})).status).toBe(409);
    expect(c.tables.Trip.find((t) => t.id === 't3').status).toBe('on_the_way');
  });

  it('logs fuel for its own buses and moves the odometer on', async () => {
    const d = await addDisplay();
    const token = await pairWall(d);
    expect((await wall(token, {action: 'fuel_add', vehicle_id: 'bus-b', litres: 40})).status).toBe(400);
    expect((await wall(token, {action: 'fuel_add', vehicle_id: 'bus-a', litres: 0})).status).toBe(400);
    const r = await wall(token, {action: 'fuel_add', vehicle_id: 'bus-a', litres: '45.5', cost: '330', odometer: '12500'});
    expect(r.status).toBe(200);
    expect(c.tables.FuelEntry[0]).toMatchObject({vehicle_id: 'bus-a', litres: 45.5, cost: 330, odometer: 12500, company_id: 'a', entered_by_name: 'Wall remote'});
    expect(c.tables.Vehicle.find((v) => v.id === 'bus-a').current_odometer).toBe(12500);
    expect((await wall(token, {action: 'wall_state'})).body.fuel[0]).toMatchObject({bus: 'Bus A', litres: 45.5});
  });

  it('marks a part used: stock comes off, the bus is written down, other companies are out of reach, and it can be undone', async () => {
    const d = await addDisplay();
    const token = await pairWall(d);
    expect((await wall(token, {action: 'part_use', part_id: 'part-b', qty: 1})).status).toBe(404);
    expect((await wall(token, {action: 'part_use', part_id: 'part-1', qty: 1, vehicle_id: 'bus-b'})).status).toBe(400);
    expect((await wall(token, {action: 'part_use', part_id: 'part-1', qty: 0})).status).toBe(400);
    expect((await wall(token, {action: 'part_use', part_id: 'part-1', qty: 1.5})).status).toBe(400);
    expect((await wall(token, {action: 'part_use', part_id: 'part-1', qty: 6})).status).toBe(409);
    expect(c.tables.Part.find((p) => p.id === 'part-1').quantity_in_stock).toBe(5);
    const r = await wall(token, {action: 'part_use', part_id: 'part-1', qty: 2, vehicle_id: 'bus-a', note: 'Front brakes'});
    expect(r.status).toBe(200);
    expect(c.tables.Part.find((p) => p.id === 'part-1').quantity_in_stock).toBe(3);
    expect(c.tables.PartUse[0]).toMatchObject({part_id: 'part-1', part_name: 'Brake pads', qty: 2, vehicle_id: 'bus-a', vehicle_name: 'Bus A', note: 'Front brakes', used_by_name: 'Wall remote'});
    const state = (await wall(token, {action: 'wall_state'})).body;
    expect(state.parts.map((p) => p.name)).toEqual(['Brake pads', 'Oil filter']);
    expect(JSON.stringify(state.parts)).not.toMatch(/unit_price|80,/);
    expect(state.part_uses[0]).toMatchObject({part: 'Brake pads', qty: 2, bus: 'Bus A'});
    expect((await wall(token, {action: 'part_use_undo', use_id: 'nope'})).status).toBe(404);
    expect((await wall(token, {action: 'part_use_undo', use_id: c.tables.PartUse[0].id})).status).toBe(200);
    expect(c.tables.Part.find((p) => p.id === 'part-1').quantity_in_stock).toBe(5);
    expect((await wall(token, {action: 'part_use_undo', use_id: c.tables.PartUse[0].id})).status).toBe(409);
    expect((await wall(token, {action: 'wall_state'})).body.part_uses).toEqual([]);
  });

  it('adds a date that comes round every year, and staff only see it through the screen', async () => {
    const d = await addDisplay({layout: 'notices'});
    const token = await pairWall(d);
    expect((await wall(token, {action: 'notes_add', kind: 'event', text: "Dana's birthday"})).status).toBe(400);
    expect((await wall(token, {action: 'notes_add', kind: 'event', text: "Dana's birthday", date: '1990-11-03', repeat_yearly: true})).status).toBe(200);
    const screen = await openWindow(d.id);
    const f = (await feed(screen)).body;
    expect(f.dates).toEqual([expect.objectContaining({date: '2026-11-03', text: "Dana's birthday", kind: 'event', yearly: true})]);
  });

  it('playback buttons from the wall iPad: only known ones, in order, once each, for a short while, and the TV app checks every second meanwhile', async () => {
    const d = await addDisplay();
    const wallToken = await pairWall(d);
    const token = await openWindow(d.id);
    expect((await wall(wallToken, {action: 'tv_key', key: 'format_disk'})).status).toBe(400);
    expect((await wall(wallToken, {action: 'tv_key'})).status).toBe(400);
    expect((await call({action: 'remote', display_token: token}, null)).body.keys).toEqual([]);
    for (const key of ['volume_up', 'play_pause', 'next']) expect((await wall(wallToken, {action: 'tv_key', key})).status).toBe(200);
    const all = (await call({action: 'remote', display_token: token}, null)).body;
    expect(all.keys.map((k) => k.k)).toEqual(['volume_up', 'play_pause', 'next']);
    expect(all.next_remote_ms).toBe(1000);
    // Only what the TV app has not done yet.
    const after = all.keys[1].n;
    expect((await call({action: 'remote', display_token: token, after_key: after}, null)).body.keys.map((k) => k.k)).toEqual(['next']);
    expect((await call({action: 'remote', display_token: token, after_key: 'x'}, null)).body.keys).toHaveLength(3);
    // Old presses are dropped, and the fast checks stop after a couple of minutes.
    vi.setSystemTime(NOW + 20 * 1000);
    expect((await call({action: 'remote', display_token: token}, null)).body.keys).toEqual([]);
    vi.setSystemTime(NOW + 3 * MIN);
    expect((await call({action: 'remote', display_token: token}, null)).body.next_remote_ms).toBe(4000);
    // A display credential can't press them.
    expect((await call({action: 'tv_key', key: 'mute', display_token: token}, null)).status).toBeGreaterThanOrEqual(400);
  });

  it('alerts over other apps: the iPad turns them on for a few hours, the TV app is told, and asks only for short lines', async () => {
    const d = await addDisplay();
    const wallToken = await pairWall(d);
    const token = await openWindow(d.id);
    expect((await call({action: 'remote', display_token: token}, null)).body.overlay).toBe(false);
    expect((await wall(wallToken, {action: 'tv_overlay', on: true, hours: 99})).status).toBe(200);
    const until = Date.parse(c.tables.OfficeDisplay.find((x) => x.id === d.id).overlay_until);
    expect(until - Date.now()).toBeGreaterThan(3.9 * 3600_000);
    expect(until - Date.now()).toBeLessThanOrEqual(4 * 3600_000 + 1000);
    expect((await call({action: 'remote', display_token: token}, null)).body.overlay).toBe(true);
    const lines = (await call({action: 'feed', display_token: token, overlay: true}, null)).body;
    expect(Object.keys(lines)).toEqual(['overlay']);
    expect(Array.isArray(lines.overlay)).toBe(true);
    expect(JSON.stringify(lines)).not.toMatch(/phone|email|plate/i);
    expect((await wall(wallToken, {action: 'tv_overlay', on: false})).status).toBe(200);
    expect((await call({action: 'remote', display_token: token}, null)).body.overlay).toBe(false);
    expect((await call({action: 'tv_overlay', display_token: token, on: true}, null)).status).toBeGreaterThanOrEqual(400);
  });
});

describe('the new office screens', () => {
  beforeEach(() => {
    c.tables.Driver = [{id: 'dr-a', company_id: 'a', full_name: 'Dana Driver', email: 'dana@test.invalid', phone: '+1 473 555 0101'}];
    c.tables.DriverDocument = [{id: 'doc1', company_id: 'a', driver_name: 'Dana Driver', kind: 'licence', expiry_date: '2026-11-20', document_number: 'DL-SECRET-9', file_uri: 'https://x/doc.pdf'}];
    c.tables.FuelEntry = [];
  });
  for (const layout of ['briefing', 'checkins', 'week', 'scoreboard', 'notices', 'expiry', 'fuel']) {
    it(`${layout}: sends only what the screen shows`, async () => {
      const d = await addDisplay({layout});
      const token = await openWindow(d.id);
      const f = await feed(token);
      expect(f.status).toBe(200);
      const text = JSON.stringify(f.body);
      for (const secret of ['555 0101', 'DL-SECRET-9', 'doc.pdf', '1 Home Road', 'gate code', '+1473555', 'Other Rider', 'B Guest', 'Other Driver']) expect(text, secret).not.toContain(secret);
    });
  }
  it('check-ins show the driver on shift, and the expiry screen the licence', async () => {
    const a = await addDisplay({layout: 'checkins'});
    const fa = (await feed(await openWindow(a.id))).body;
    expect(fa.checkins.drivers[0]).toMatchObject({name: 'Dana Driver', status: 'in', bus: 'Bus A'});
    const b = await addDisplay({layout: 'expiry'});
    const fb = (await feed(await openWindow(b.id))).body;
    expect(fb.expiry.documents[0]).toMatchObject({who: 'Dana Driver', what: 'Driving licence', date: '2026-11-20', expired: false});
    expect(fb.expiry.services_overdue).toBe(1);
  });
  it('the briefing takes over after opening when turned on', async () => {
    // NOW is Sunday 12:00 in Grenada; open every day from 11:45 for 30 minutes of briefing.
    const d = await addDisplay({layout: 'fleet', briefing_minutes: 30, office_hours: {on: true, days: [0, 1, 2, 3, 4, 5, 6], start: '11:45', end: '20:00'}});
    const f = (await feed(await openWindow(d.id))).body;
    expect(f.display.layout).toBe('briefing');
    expect(f.briefing).toMatchObject({jobs_today: expect.any(Number), services_overdue: 1});
  });
});

describe('the McSween TV home screen: apps and YouTube', () => {
  it('the TV reports its apps; the iPad opens only those, and picking a screen brings the app back', async () => {
    const d = await addDisplay();
    const token = await openWindow(d.id);
    const apps = [{package: 'com.google.android.youtube.tv', label: 'YouTube'}, {package: 'com.spotify.tv.android', label: 'Spotify <b>'}, {package: 'bad pkg', label: 'x'}, {package: 'com.google.android.youtube.tv', label: 'dup'}];
    expect((await call({action: 'tv_apps', display_token: token, apps}, null)).body).toEqual({ok: true, apps: 2});
    expect(row(d.id).tv_apps).toEqual([{package: 'com.spotify.tv.android', label: 'Spotify b'}, {package: 'com.google.android.youtube.tv', label: 'YouTube'}]);
    expect((await call({action: 'tv_apps', apps}, null)).status).toBe(401);
    expect((await call({action: 'command', display_id: d.id, command: 'open_app', app: 'com.netflix.ninja'}, 'admin-1')).status).toBe(400);
    expect((await call({action: 'command', display_id: d.id, command: 'open_app', app: 'com.spotify.tv.android'}, 'admin-1')).status).toBe(200);
    let r = (await call({action: 'remote', display_token: token}, null)).body;
    expect(r.command).toMatchObject({name: 'open_app', app: 'com.spotify.tv.android'});
    expect(c.tables.AuditLog.some((a) => /opened Spotify b/.test(a.summary))).toBe(true);
    await call({action: 'show', display_id: d.id, layout: 'calendar'}, 'admin-1');
    r = (await call({action: 'remote', display_token: token}, null)).body;
    expect(r.command).toMatchObject({name: 'front'});
    expect((await call({action: 'list'}, 'admin-1')).body.displays[0].tv_apps).toHaveLength(2);
  });

  it('plays a YouTube video or playlist from a link, and nothing that isn\'t YouTube', async () => {
    const d = await addDisplay();
    const token = await openWindow(d.id);
    for (const url of ['https://evil.example/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'https://youtube.com/watch?v=short', '']) {
      expect((await call({action: 'video', display_id: d.id, url}, 'admin-1')).status, url).toBe(400);
    }
    expect((await call({action: 'video', display_id: d.id, url: 'https://youtu.be/dQw4w9WgXcQ?si=abc', hours: 1}, 'admin-1')).status).toBe(200);
    let v = (await feed(token)).body.display.video;
    expect(v).toMatchObject({video_id: 'dQw4w9WgXcQ', list: null, sound: true});
    expect(Date.parse(v.until)).toBe(NOW + 60 * MIN);
    await call({action: 'video', display_id: d.id, url: 'https://music.youtube.com/playlist?list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG'}, 'admin-1');
    v = (await feed(token)).body.display.video;
    expect(v).toMatchObject({video_id: null, list: 'PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG'});
    expect((await call({action: 'video', display_id: d.id, clear: true}, 'admin-1')).status).toBe(200);
    expect((await feed(token)).body.display.video).toBeNull();
  });
});

describe('request hygiene', () => {
  it('rejects unknown actions, bad JSON and oversized bodies', async () => {
    expect((await call({action: 'drop_tables'}, 'admin-1')).status).toBe(400);
    expect((await fn(new Request('https://isolated.test', {method: 'POST', body: '{'}))).status).toBe(400);
    expect((await fn(new Request('https://isolated.test', {method: 'POST', body: JSON.stringify({action: 'feed', pad: 'x'.repeat(90_000)})}))).status).toBe(413);
    expect((await fn(new Request('https://isolated.test', {method: 'GET'}))).status).toBe(405);
  });
  it('hashes stored secrets with sha-256', () => {
    expect(digest('x')).toHaveLength(64);
  });
});
