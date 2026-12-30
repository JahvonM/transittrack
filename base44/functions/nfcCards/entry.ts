import { changePassengerCompany, removePassenger } from '../../shared/passengerCompany.ts';
import { retry429 } from '../../shared/retry429.ts';
import { CARD_STATUS_TEXT, STOP_REASON, STOP_STATUSES, canReactivate, cardStatus } from '../../shared/cardStatus.ts';
import { signupDay } from '../../shared/signupDay.ts';
import { cardEmail, rideChangedEmail, sendAccountEmail } from '../../shared/accountEmails.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { clientForOperator } from '../../shared/operators.ts';


async function liveMembership(base44, row, companyReads = new Map()) {
 if (!row.expires_at && !row.code_hash) return true; // Explicit admin approval.
 if (!row.code_hash || (row.scope !== 'passenger' && !(Date.parse(row.expires_at) > Date.now()))) return false;
 if (!companyReads.has(row.company_id)) companyReads.set(row.company_id,
  base44.asServiceRole.entities.Company.get(row.company_id).catch(error => {
   if ((error.status ?? error.response?.status) === 404) return null;
   throw error;
  }));
 const company = await companyReads.get(row.company_id);
 if(!company) return false;
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(company.access_code || ''));
 const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 return row.code_hash===hash;
}

async function approvedCompanies(base44, user, scope) {
  const rows = await base44.asServiceRole.entities.CompanyMembership.filter({ user_id: user.id, active: true }, '-updated_date', 100);
  const approved=[];
  const companyReads=new Map();for(const row of rows) if(row.scope === (scope || (user.role === 'company' ? 'manager' : 'passenger')) && await liveMembership(base44,row,companyReads)) approved.push(row.company_id);
  return approved;
}
async function approvedStaffIds(base44, companyId) {
  const rows = await base44.asServiceRole.entities.CompanyMembership.filter({ company_id: companyId, active: true, scope: 'passenger' }, '-updated_date', 5000);
  const ids=new Set();
  const companyReads=new Map();for(const row of rows) if(await liveMembership(base44,row,companyReads)) ids.add(row.user_id);
  return ids;
}

// Staff NFC card issuing (Admin → Card issuing). Cards are identified by the
// chip's built-in ID (UID), which is what the bus boarding kiosks already
// match on, so an issued card works for check-in straight away.
//
// Actions: people · issue · verify · revoke (suspend / lost / revoke) ·
// reactivate · add_holder · set_bus · send_to_bus · keypad_code ·
// set_company · remove_person (admins only)
// Admins see everyone; company managers only their own company.
// Bus staff belong to a company and are linked to one bus; their card list
// is sent to that bus's boarding tablet.

function randomDigits(len) {
 let out = '';
 while (out.length < len) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < 250) out += b % 10; }
 return out;
}

const normalizeUid = (v) => String(v || '').replace(/[^0-9a-f]/gi, '').toUpperCase();
const clean = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, max);
const flagActive = (on, until) => !!on && !!until && Date.parse(until) > Date.now();

const ACCESS_BY_ROLE = {
  Driver: 'DEPOT_DRIVER_ZONE',
  Mechanic: 'DEPOT_WORKSHOP',
  Staff: 'STAFF_BUS_BOARDING',
  Dispatcher: 'DEPOT_DISPATCH',
  Inspector: 'DEPOT_ALL_ACCESS',
  Supervisor: 'DEPOT_ALL_ACCESS',
};

async function audit(base44, user, fields) {
  try {
    await base44.asServiceRole.entities.AuditLog.create({
      actor_email: user.email || '', actor_name: user.full_name || user.email || '', actor_role: user.role || '',
      entity: 'NfcCard', page: '/admin/cards', ...fields,
    });
  } catch { /* logging must never block issuing */ }
}

// Everyone who can hold a card, as one list: drivers, mechanics, staff
// (directory contacts merged with staff logins) and extra card holders.
async function loadPeople(base44, companyFilter) {
  const sr = base44.asServiceRole.entities;
  // Directory reads must not burst or turn a failed card ledger into "no card".
  const drivers = await retry429(() => sr.Driver.list('-updated_date', 1000));
  const users = await retry429(() => sr.User.list());
  const contacts = await retry429(() => sr.Contact.list('-updated_date', 1000));
  const holders = await retry429(() => sr.CardHolder.list('-updated_date', 1000));
  const vehicles = await retry429(() => sr.Vehicle.list('-updated_date', 500));
  const cards = await retry429(() => sr.NfcCard.list('-issue_date', 3000));
  const kiosks = await retry429(() => sr.KioskDevice.filter({ kiosk_type: 'bus_boarding' }));
  const companies = await retry429(() => sr.Company.list('-updated_date', 1000));
  const companyName = new Map(companies.map(c=>[c.id,c.name]));
  const vehicleName = new Map(vehicles.map((v) => [v.id, v.fleet_number ? `${v.name} (${v.fleet_number})` : v.name]));
  const inCompany = (cid) => !companyFilter || cid === companyFilter;
  const vehicleByDriver = new Map();
  for (const v of vehicles) {
    const key = (v.driver_email || '').toLowerCase();
    if (key && !vehicleByDriver.has(key)) vehicleByDriver.set(key, v.fleet_number ? `${v.name} (${v.fleet_number})` : v.name);
  }
  const memberships = await retry429(() => sr.CompanyMembership.filter({ active: true, scope: 'passenger' }, '-updated_date', 5000));
  const live=[];
  // The directory has already read these companies. Reuse only this request's
  // snapshot rather than reading the same company once for every passenger.
  const companyReads = new Map(companies.map(company => [company.id, company]));
  for(const row of memberships) if(await liveMembership(base44,row,companyReads)) live.push(row);
  const trustedUsers = users.map(u => {
    const membership=live.find(m=>m.user_id===u.id && (!companyFilter || m.company_id===companyFilter));
    return {...u,company_id:membership?.company_id || '',vehicle_id:membership?.vehicle_id || '',vehicle_name:membership?.vehicle_name || ''};
  });
  const people = [];
  for (const d of drivers) {
    if (!inCompany(d.company_id)) continue;
    people.push({ source: 'driver', id: d.id, type: 'driver', role: 'Driver', name: d.full_name, email: d.email || '',
      employee_id: d.employee_id || '', company_id: d.company_id || '', company_name: d.company_name || '',
      assigned_vehicle: vehicleByDriver.get((d.email || '').toLowerCase()) || '', legacy_tag: d.nfc_card_uid || '' });
  }
  for (const u of trustedUsers) {
    if (u.role !== 'mechanic' || !inCompany(u.company_id)) continue;
    people.push({ source: 'user', id: u.id, type: 'mechanic', role: 'Mechanic', name: u.display_name || u.full_name || u.email, email: u.email || '',
      employee_id: u.employee_id || '', company_id: u.company_id || '', company_name: '', assigned_vehicle: '', legacy_tag: '' });
  }
  const staffUsers = new Map(trustedUsers.filter((u) => ['staff','passenger'].includes(u.role) && inCompany(u.company_id)).map((u) => [(u.email || '').toLowerCase(), u]));
  const contactEmails = new Set();
  for (const c of contacts) {
    if (!inCompany(c.company_id)) continue;
    const email = (c.email || '').toLowerCase();
    if (email) contactEmails.add(c.company_id + ':' + email);
    const candidate = staffUsers.get(email);
    // No account for this email: {}. (On Supabase an empty company is left out
    // of the record, so "no account" and "no company" must not count as a match.)
    const u = candidate && candidate.company_id === c.company_id ? candidate : {};
    // Keep an existing account-owned card attached to its canonical holder
    // when the directory also has a same-company contact for that email.
    const accountCard = u.id && cards.find(card => card.holder_source === 'user' && card.holder_id === u.id && card.company_id === c.company_id && card.is_active);
    const contactCard = cards.find(card => card.holder_source === 'contact' && card.holder_id === c.id && card.is_active);
    const useAccount = !!accountCard && !contactCard;
    people.push({ source: useAccount ? 'user' : 'contact', id: useAccount ? u.id : c.id, type: 'staff', directory_type: c.type || 'passenger', role: 'Staff', name: u.display_name || c.name || u.full_name || 'Staff', email: c.email || '',
      employee_id: c.employee_id || u.employee_id || '', company_id: c.company_id || '', company_name: c.company_name || '', phone: c.phone || u.phone || '', photo_url: u.photo_url || '', registered: !!u.id,
      pickup_name: c.pickup_name || u.pickup_name || '', pickup_lat: c.pickup_lat ?? u.pickup_lat, pickup_lng: c.pickup_lng ?? u.pickup_lng, dropoff_name: c.dropoff_name || '', dropoff_lat: c.dropoff_lat, dropoff_lng: c.dropoff_lng,
      vehicle_id: c.vehicle_id || '', assigned_vehicle: (c.vehicle_id && vehicleName.get(c.vehicle_id)) || c.vehicle_name || '',
      legacy_tag: (useAccount ? u.nfc_tag_id : c.nfc_card_tag) || '', access_code: c.access_code || '',
      late_active: flagActive(u.late_snooze_active, u.late_until), late_until: u.late_until || null,
      skip_active: flagActive(u.skip_pickup_today, u.skip_pickup_until), skip_until: u.skip_pickup_until || null,
      contact_id: c.id, custom_values: c.custom_values && typeof c.custom_values === 'object' ? c.custom_values : {} });
  }
  for (const [email, u] of staffUsers) {
    if (contactEmails.has(u.company_id + ':' + email) || !inCompany(u.company_id)) continue;
    people.push({ source: 'user', id: u.id, type: 'staff', role: 'Staff', name: u.display_name || u.full_name || u.email, email: u.email || '',
      employee_id: u.employee_id || '', company_id: u.company_id || '', company_name: companyName.get(u.company_id) || '', phone: u.phone || '', photo_url: u.photo_url || '', registered: true,
      pickup_name: u.pickup_name || '', pickup_lat: u.pickup_lat, pickup_lng: u.pickup_lng, vehicle_id: u.vehicle_id || '', assigned_vehicle: vehicleName.get(u.vehicle_id) || u.vehicle_name || '', legacy_tag: u.nfc_tag_id || '',
      access_code: '', late_active: flagActive(u.late_snooze_active, u.late_until), late_until: u.late_until || null,
      skip_active: flagActive(u.skip_pickup_today, u.skip_pickup_until), skip_until: u.skip_pickup_until || null });
  }
  for (const h of holders) {
    if (!inCompany(h.company_id)) continue;
    people.push({ source: 'cardholder', id: h.id, type: 'other', role: h.role || 'Other', name: h.full_name, email: '',
      employee_id: h.employee_id || '', company_id: h.company_id || '', company_name: h.company_name || '',
      assigned_vehicle: h.assigned_vehicle || '', legacy_tag: '' });
  }

  // Company workplace is authoritative; legacy per-person destinations are ignored.
  const destinations = new Map();
  for (const companyId of new Set(people.filter(p => p.type === 'staff' && p.company_id).map(p => p.company_id))) {
    const rows = await retry429(() => sr.Workplace.filter({ company_id: companyId }, '-updated_date', 5));
    const place = rows.find(w => w.company_id === companyId && w.lat != null && w.lng != null
      && Number.isFinite(Number(w.lat)) && Math.abs(Number(w.lat)) <= 90
      && Number.isFinite(Number(w.lng)) && Math.abs(Number(w.lng)) <= 180);
    destinations.set(companyId, place);
  }
  for (const p of people) if (p.type === 'staff') {
    const place = destinations.get(p.company_id);
    p.dropoff_name = place?.name || (place ? companyName.get(p.company_id) || 'Company address' : '');
    p.dropoff_lat = place ? Number(place.lat) : null;
    p.dropoff_lng = place ? Number(place.lng) : null;
  }

  const today = new Date().toISOString().slice(0, 10);
  const cardsByHolder = new Map();
  for (const c of cards) {
    const k = `${c.holder_source}:${c.holder_id}`;
    if (!cardsByHolder.has(k)) cardsByHolder.set(k, []);
    cardsByHolder.get(k).push(c);
  }
  const protectedCodes=await sr.PassengerAccessCredential.filter(companyFilter?{company_id:companyFilter}:{},'-updated_date',5000);
  for (const p of people) {
    p.key = `${p.source}:${p.id}`;
    p.has_access_code=!!p.access_code||protectedCodes.some(c=>p.source==='user'?c.user_id===p.id:c.contact_id===p.id);
    p.access_code='';
    const list = cardsByHolder.get(p.key) || [];
    const active = list.find((c) => c.is_active);
    p.card = active || null;
    p.status = active
      ? (active.expiry_date && active.expiry_date < today ? 'Expired' : 'Card Issued')
      : p.legacy_tag ? 'Card Issued'
      : list.length ? 'Revoked' : 'Unassigned';
    p.default_access = ACCESS_BY_ROLE[p.role] || 'DEPOT_GENERAL';
  }
  people.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  return {
    people,
    cards: cards.filter((c) => inCompany(c.company_id)).map((c) => ({ ...c, status: cardStatus(c) })),
    vehicles: vehicles.filter((v) => inCompany(v.company_id))
      .map((v) => ({ id: v.id, name: vehicleName.get(v.id), company_id: v.company_id || '' }))
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true })),
    tablets: kiosks.filter((k) => inCompany(k.company_id) && k.vehicle_id)
      // When the tablet says it last downloaded its card list (it reports this with every check-in).
      .map((k) => ({ id: k.id, label: k.label || '', vehicle_id: k.vehicle_id, paired: !!k.paired, active: k.status === 'active', last_seen: k.last_seen || null, directory_sent_at: k.directory_sent_at || null,
        list_downloaded_at: k.app_health?.saved_list_at || null, list_count: Number.isFinite(k.app_health?.saved_list_count) ? k.app_health.saved_list_count : null })),
  };
}

// Tell every boarding tablet on this bus to download the card list now.
async function sendToBus(base44, user, vehicleId) {
  const sr = base44.asServiceRole.entities;
  const tablets = (await sr.KioskDevice.filter({ vehicle_id: vehicleId, kiosk_type: 'bus_boarding' }))
    .filter((k) => k.status === 'active' && k.paired);
  const at = new Date().toISOString();
  for (const k of tablets) await sr.KioskDevice.update(k.id, { directory_sent_at: at });
  if (tablets.length) {
    await audit(base44, user, { action: 'update', entity: 'KioskDevice', record_id: tablets[0].id, summary: `Sent staff cards to ${tablets[0].vehicle_name || 'bus'} tablet${tablets.length > 1 ? `s (${tablets.length})` : ''}` });
  }
  return { sent: tablets.length, sent_at: at };
}

// Ask this company's boarding tablets to download their card list again, so
// a stopped or restored card changes there at their next check: about 30
// seconds for a tablet that is online, when it reconnects for one that isn't.
// A tablet that stays offline keeps its saved list until it expires (24 h).
async function refreshCompanyTablets(base44, companyId) {
  if (!companyId) return 0;
  try {
    const sr = base44.asServiceRole.entities;
    const tablets = (await sr.KioskDevice.filter({ company_id: companyId, kiosk_type: 'bus_boarding' }))
      .filter((k) => k.company_id === companyId && k.status === 'active' && k.paired);
    const at = new Date().toISOString();
    for (const k of tablets) await sr.KioskDevice.update(k.id, { directory_sent_at: at });
    return tablets.length;
  } catch { return 0; }
}

const STOP_AUDIT = { suspended: 'card_suspended', lost: 'card_lost', revoked: 'card_revoked' };

// Tells the card holder by email (Admin → Notifications → Bus card changes).
// Only the last four characters of the card are shown. Never blocks or undoes
// the card change.
async function tellCardHolder(base44, card, event, { email = '', name = '', bus = '' } = {}) {
  try {
    const sr = base44.asServiceRole.entities;
    let to = email, who = name || card.holder_name || '';
    if (!to) {
      const holder = card.holder_source === 'contact' ? await sr.Contact.get(card.holder_id)
        : card.holder_source === 'user' ? await sr.User.get(card.holder_id)
          : card.holder_source === 'driver' ? await sr.Driver.get(card.holder_id) : null;
      to = holder?.email || '';
      who = who || holder?.full_name || holder?.name || '';
    }
    await sendAccountEmail(base44, 'card_update', to, cardEmail({ name: who, event, uid: card.card_uid, bus: bus || card.assigned_vehicle || '' }), { companyId: card.company_id || '' });
  } catch { /* the card change stands; the email is a courtesy */ }
}

async function loadVehicleFor(base44, vehicleId, companyFilter) {
  const v = vehicleId ? await base44.asServiceRole.entities.Vehicle.get(vehicleId).catch(() => null) : null;
  if (!v || (companyFilter && v.company_id !== companyFilter)) return null;
  return v;
}

// Who (if anyone) already holds this UID, from card records or older badge fields.
async function findOwner(base44, uid) {
  // A card number is unique across every operator, so look everywhere; but a
  // holder of another operator is never named (shared/operators.ts).
  const sr = base44.asServiceRole.everyone || base44.asServiceRole.entities;
  const op = base44.asServiceRole.operatorId || '';
  const elsewhere = (row) => !!op && !!row?.operator_id && row.operator_id !== op;
  const [cards, contacts, users, drivers] = await Promise.all([
    sr.NfcCard.filter({ card_uid: uid, is_active: true }),
    sr.Contact.filter({ nfc_card_tag: uid }),
    Promise.resolve([]),
    sr.Driver.filter({ nfc_card_uid: uid }),
  ]);
  const first = cards[0] || contacts[0] || users[0] || drivers[0];
  if (elsewhere(first)) return { key: 'elsewhere', name: 'another operator', card: null, elsewhere: true };
  if (cards.length) return { key: `${cards[0].holder_source}:${cards[0].holder_id}`, name: cards[0].holder_name, card: cards[0] };
  if (contacts.length) return { key: `contact:${contacts[0].id}`, name: contacts[0].name };
  if (users.length) return { key: `user:${users[0].id}`, name: users[0].full_name || users[0].email };
  if (drivers.length) return { key: `driver:${drivers[0].id}`, name: drivers[0].full_name };
  return null;
}

async function setTag(base44, source, id, uid, extra = {}) {
  const sr = base44.asServiceRole.entities;
  if (source === 'contact') return sr.Contact.update(id, { nfc_card_tag: uid, ...extra });
  if (source === 'user') return sr.User.update(id, { nfc_tag_id: uid, ...extra });
  if (source === 'driver') return sr.Driver.update(id, { nfc_card_uid: uid, ...extra });
  if (source === 'cardholder' && Object.keys(extra).length) return sr.CardHolder.update(id, extra);
}

async function allocatePassengerCode(base44,person,companyId) {
 const db=base44.asServiceRole.entities;let code='',token_hash='';
 for(let i=0;i<50;i++) {
  const candidate=randomDigits(12);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(candidate));
  const hash=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  const [protectedRows,legacyContacts]=await Promise.all([db.PassengerAccessCredential.filter({token_hash:hash},'-updated_date',1),db.Contact.filter({access_code:candidate},'-updated_date',1)]);
  if(!protectedRows.length&&!legacyContacts.length){code=candidate;token_hash=hash;break;}
 }
 if(!code)throw Object.assign(new Error('Could not allocate a unique code'),{status:503});
 const user=person.source==='user';
 const identity=user?{user_id:person.id}:{contact_id:person.id};
 const old=await db.PassengerAccessCredential.filter(identity,'-updated_date',1);
 const data={user_id:user?person.id:'',contact_id:user?'':person.id,company_id:companyId,token_hash,issued_at:new Date().toISOString()};
 if(old[0])await db.PassengerAccessCredential.update(old[0].id,data);else await db.PassengerAccessCredential.create(data);
 // New Contact codes are never persisted as plaintext. Legacy rows need reissue.
 if(!user)await db.Contact.update(person.id,{access_code:''});
 return code;
}
export default async function (req) {
  try {
    const client = createClientFromRequest(req);
    const user = await client.auth.me().catch(error => {
      if ((error?.status ?? error?.response?.status) === 401) return null;
      throw error;
    });
    if (!user || !['admin', 'company'].includes(user.role)) return Response.json({ error: 'Admins only' }, { status: 403 });
    // An admin works inside their own operator (shared/operators.ts): every
    // helper below reads and writes through this client.
    const base44 = clientForOperator(client, user);
    const approved = user.role === 'admin' ? [] : await approvedCompanies(base44, user);
    if (user.role === 'company' && approved.length !== 1) return Response.json({ error: 'Approved company membership required' }, { status: 403 });
    const companyFilter = user.role === 'company' ? approved[0] : null;
    const operator = user.full_name || user.email || 'Operator';
    const body = await req.json().catch(() => ({}));
    const sr = base44.asServiceRole.entities;

    switch (body.action) {
      case 'people':
        return Response.json(await loadPeople(base44, companyFilter));
      case 'directory': {
        const { people, vehicles } = await loadPeople(base44, companyFilter);
        const fields = ['key','source','id','name','email','phone','photo_url','company_id','company_name','employee_id','vehicle_id','assigned_vehicle','pickup_name','pickup_lat','pickup_lng','registered','status','directory_type','dropoff_name','dropoff_lat','dropoff_lng','late_active','late_until','skip_active','skip_until'];
        return Response.json({
          people: people.filter(p => p.type === 'staff').map(p => Object.fromEntries(fields.filter(k => p[k] !== undefined).map(k => [k,p[k]]))),
          vehicles,
        });
      }

      case 'set_company': {
        if (user.role !== 'admin') return Response.json({ error: 'Only admins can assign a company' }, { status: 403 });
        if (typeof body.company_id !== 'string' || !body.company_id) return Response.json({ error: 'Choose a company' }, { status: 400 });
        const company = await sr.Company.get(body.company_id);
        if (!company) return Response.json({ error: 'Company not found' }, { status: 404 });
        const { people } = await loadPeople(base44, null);
        const person = people.find(p => p.key === body.person_key && p.type === 'staff');
        if (!person) return Response.json({ error: 'Passenger not found' }, { status: 404 });
        if (person.company_id === company.id) return Response.json({ ok: true });
        await changePassengerCompany(sr, person, company);
        await audit(base44, user, { action: 'update', entity: person.source === 'user' ? 'User' : 'Contact', record_id: person.id, summary: `Assigned ${person.name} to ${company.name}` });
        await refreshCompanyTablets(base44, person.company_id);
        return Response.json({ ok: true });
      }

      // Admin → Passengers → Remove passenger: out completely (see removePassenger).
      case 'remove_person': {
        if (user.role !== 'admin') return Response.json({ error: 'Only admins can remove a passenger' }, { status: 403 });
        const { people } = await loadPeople(base44, null);
        const person = people.find(p => p.key === body.person_key && p.type === 'staff');
        if (!person) return Response.json({ error: 'Passenger not found' }, { status: 404 });
        const done = await removePassenger(sr, person, base44.asServiceRole.deleteSignIn?.bind(base44.asServiceRole));
        await audit(base44, user, { action: 'delete', entity: person.source === 'user' ? 'User' : 'Contact', record_id: person.id, page: '/admin/directory',
          summary: `Removed passenger ${person.name}: ${done.cards} card${done.cards === 1 ? '' : 's'} stopped${done.logins ? ', app login deleted' : ''}` });
        // Their boarding tablets drop them at the next list download.
        for (const companyId of done.companies) await refreshCompanyTablets(base44, companyId);
        return Response.json({ ok: true, cards_stopped: done.cards, login_deleted: done.logins > 0 });
      }

      case 'issue': {
        const uid = normalizeUid(body.uid);
        if (uid.length < 8 || uid.length > 20) return Response.json({ ok: false, code: 'bad_uid', error: 'That card ID looks wrong. Tap the card again.' });
        const { people } = await loadPeople(base44, companyFilter);
        const person = people.find((p) => p.key === body.person_key);
        if (!person) return Response.json({ ok: false, code: 'no_person', error: 'Pick a person first.' }, { status: 404 });

        if (person.type === 'staff' && !person.company_id) return Response.json({ error: 'Approve this passenger’s company membership before issuing a card.' }, { status: 403 });
        const owner = await findOwner(base44, uid);
        if (owner && companyFilter && (!owner.card || owner.card.company_id !== companyFilter)) return Response.json({ error: 'Card is already assigned' }, { status: 409 });
        if (owner) {
          const same = owner.key === person.key;
          const msg = same ? `This card is already ${person.name}'s card.` : `Card ${uid} is already assigned to ${owner.name}.`;
          await audit(base44, user, { action: 'card_rejected', card_uid: uid, status: 'ERROR', record_id: owner.card?.id || '', summary: `Refused to issue ${uid} to ${person.name}: ${msg}` });
          return Response.json({ ok: false, code: same ? 'already_theirs' : 'duplicate', error: msg, owner_name: owner.name });
        }

        // A new card replaces the person's previous one, including a
        // suspended one (it can no longer be switched back on).
        const now = new Date().toISOString();
        const previous = await sr.NfcCard.filter({ holder_source: person.source, holder_id: person.id, is_active: true });
        for (const c of previous) {
          await sr.NfcCard.update(c.id, { is_active: false, status: 'replaced', revoked_at: now, revoked_by: operator, revoke_reason: 'Replaced by a new card' });
        }
        const suspended = (await sr.NfcCard.filter({ holder_source: person.source, holder_id: person.id, is_active: false }))
          .filter((c) => cardStatus(c) === 'suspended');
        for (const c of suspended) await sr.NfcCard.update(c.id, { status: 'replaced', revoke_reason: 'Replaced by a new card' });

        const employeeId = clean(body.employee_id, 40) || person.employee_id || '';
        const card = await sr.NfcCard.create({
          card_uid: uid, card_type: clean(body.card_type, 60), holder_type: person.type, holder_source: person.source,
          holder_id: person.id, holder_name: person.name, employee_id: employeeId, role: person.role,
          assigned_vehicle: person.assigned_vehicle, company_id: person.company_id, company_name: person.company_name,
          access_level: clean(body.access_level, 60) || person.default_access,
          expiry_date: /^\d{4}-\d{2}-\d{2}$/.test(body.expiry_date || '') ? body.expiry_date : undefined,
          issue_date: now, issued_by: operator, is_active: true, status: 'active',
        });
        await setTag(base44, person.source, person.id, uid, employeeId && employeeId !== person.employee_id ? { employee_id: employeeId } : {});
        await audit(base44, user, {
          action: 'card_programmed', card_uid: uid, status: 'SUCCESS', record_id: card.id,
          summary: `Issued card ${uid} to ${person.name} (${person.role}${person.assigned_vehicle ? `, ${person.assigned_vehicle}` : ''}) · ${card.access_level}${previous.length ? ' · replaced previous card' : ''}`,
        });
        // The new card goes straight to their bus's boarding tablet.
        const delivery = person.vehicle_id ? await sendToBus(base44, user, person.vehicle_id).catch(() => ({ sent: 0 })) : { sent: 0 };
        await tellCardHolder(base44, card, previous.length ? 'replaced' : 'issued', { email: person.email, name: person.name, bus: person.assigned_vehicle });
        return Response.json({ ok: true, card, replaced: previous.length, sent_to_bus: delivery.sent });
      }

      case 'verify': {
        const uid = normalizeUid(body.uid);
        const owner = uid ? await findOwner(base44, uid) : null;
        if (owner && companyFilter && (!owner.card || owner.card.company_id !== companyFilter)) return Response.json({ error: 'Card is outside your company' }, { status: 403 });
        await audit(base44, user, { action: 'card_verified', card_uid: uid, status: owner ? 'SUCCESS' : 'ERROR', summary: owner ? `Checked card ${uid}: ${owner.name}` : `Checked card ${uid}: not issued` });
        return Response.json({ ok: true, uid, owner: owner ? { key: owner.key, name: owner.name, card: owner.card || null } : null });
      }

      // Stop a card: suspended (can be switched back on), lost, or revoked.
      // A suspended card can later be marked lost or revoked.
      case 'revoke': {
        const card = await sr.NfcCard.get(body.card_id).catch(() => null);
        if (!card || (companyFilter && card.company_id !== companyFilter)) return Response.json({ error: 'Card not found' }, { status: 404 });
        if (body.status !== undefined && !(STOP_STATUSES as readonly string[]).includes(body.status)) return Response.json({ error: 'Choose suspend, lost or revoke' }, { status: 400 });
        const status = body.status || 'revoked';
        const current = cardStatus(card);
        if (current !== 'active' && !(current === 'suspended' && status !== 'suspended')) return Response.json({ ok: true, card: { ...card, status: current } });
        const updated = await sr.NfcCard.update(card.id, {
          is_active: false, status, revoked_at: current === 'active' ? new Date().toISOString() : card.revoked_at || new Date().toISOString(),
          revoked_by: operator, revoke_reason: clean(body.reason, 200) || STOP_REASON[status],
        });
        // Stop the card opening check-in too (only if it's still the one on file).
        try {
          const src = card.holder_source;
          if (src === 'contact') { const c = await sr.Contact.get(card.holder_id); if (c?.nfc_card_tag === card.card_uid) await sr.Contact.update(c.id, { nfc_card_tag: '' }); }
          if (src === 'user') { const u = await sr.User.get(card.holder_id); if (u?.nfc_tag_id === card.card_uid) await sr.User.update(u.id, { nfc_tag_id: '' }); }
          if (src === 'driver') { const d = await sr.Driver.get(card.holder_id); if (d?.nfc_card_uid === card.card_uid) await sr.Driver.update(d.id, { nfc_card_uid: '' }); }
        } catch { /* person may have been deleted */ }
        await audit(base44, user, { action: STOP_AUDIT[status], card_uid: card.card_uid, status: 'SUCCESS', record_id: card.id, summary: `${CARD_STATUS_TEXT[status]} card ${card.card_uid} (${card.holder_name}): ${updated.revoke_reason}${current === 'suspended' ? ' · was suspended' : ''}` });
        const tablets = await refreshCompanyTablets(base44, card.company_id);
        await tellCardHolder(base44, card, status);
        return Response.json({ ok: true, card: { ...updated, status }, tablets_told: tablets });
      }

      // Switch a suspended card back on. Lost, revoked and replaced cards
      // can't be: issue the card again or issue a new one.
      case 'reactivate': {
        const card = await sr.NfcCard.get(body.card_id).catch(() => null);
        if (!card || (companyFilter && card.company_id !== companyFilter)) return Response.json({ error: 'Card not found' }, { status: 404 });
        const current = cardStatus(card);
        if (current === 'active') return Response.json({ ok: true, card: { ...card, status: current } });
        if (!canReactivate(card)) return Response.json({ error: `A ${CARD_STATUS_TEXT[current].toLowerCase()} card can't be switched back on. Issue the card again, or issue a new one.` }, { status: 409 });
        const uid = normalizeUid(card.card_uid);
        const holderKey = `${card.holder_source}:${card.holder_id}`;
        const owner = await findOwner(base44, uid);
        if (owner && owner.key !== holderKey) return Response.json({ error: companyFilter && owner.card?.company_id !== companyFilter ? 'Card is already assigned' : `Card ${uid} is now assigned to ${owner.name}.` }, { status: 409 });
        const others = (await sr.NfcCard.filter({ holder_source: card.holder_source, holder_id: card.holder_id, is_active: true }))
          .filter((c) => c.id !== card.id);
        if (others.length) return Response.json({ error: `${card.holder_name} already has another active card. Stop that card first.` }, { status: 409 });
        const updated = await sr.NfcCard.update(card.id, { is_active: true, status: 'active', revoked_at: null, revoked_by: '', revoke_reason: '' });
        await setTag(base44, card.holder_source, card.holder_id, uid).catch(() => {});
        await audit(base44, user, { action: 'card_reactivated', card_uid: uid, status: 'SUCCESS', record_id: card.id, summary: `Switched card ${uid} (${card.holder_name}) back on after suspension` });
        const tablets = await refreshCompanyTablets(base44, card.company_id);
        await tellCardHolder(base44, card, 'reactivated');
        return Response.json({ ok: true, card: { ...updated, status: 'active' }, tablets_told: tablets });
      }

      // Keypad code for the bus boarding tablets (staff who forget their card).
      case 'keypad_code': {
        const { people } = await loadPeople(base44, companyFilter);
        const person = people.find((p) => p.key === body.person_key);
        if (!person) return Response.json({ error: 'Pick a person first.' }, { status: 404 });
        if (person.type !== 'staff') return Response.json({ error: 'Keypad codes are for bus staff.' }, { status: 400 });
        const code=await allocatePassengerCode(base44,person,person.company_id);
        await audit(base44, user, { action: 'update', entity: person.source === 'user' ? 'User' : 'Contact', record_id: person.id, summary: `New keypad code for ${person.name}` });
        return Response.json({ ok: true, code });
      }

      // New bus staff for a company, linked to one of that company's buses.
      case 'add_holder': {
        const name = clean(body.full_name);
        if (!name) return Response.json({ error: 'Name is required' }, { status: 400 });
        const vehicle = await loadVehicleFor(base44, clean(body.vehicle_id, 40), companyFilter);
        if (!vehicle) return Response.json({ error: 'Pick their bus' }, { status: 400 });
        const company_id = vehicle.company_id || companyFilter || clean(body.company_id, 40);
        if (!company_id) return Response.json({ error: 'Pick a company' }, { status: 400 });
        let company_name = '';
        try { company_name = (await sr.Company.get(company_id))?.name || ''; } catch { /* ignore */ }
        const contact = await sr.Contact.create({
          name, type: 'staff', company_id, company_name, vehicle_id: vehicle.id, vehicle_name: vehicle.name,
        });
        await audit(base44, user, { action: 'create', entity: 'Contact', record_id: contact.id, summary: `Added bus staff ${name} (${company_name || 'company'} · ${vehicle.name})` });
        return Response.json({ ok: true, person_key: `contact:${contact.id}`, contact });
      }

      // Set a passenger's pickup without changing their card, bus or role.
      // Resolve linked records on the server; never accept a user/contact ID list.
      case 'set_pickup': {
        const actor = await sr.User.get(user.id).catch(() => null);
        if (!actor || actor.role !== user.role || !['admin', 'company'].includes(actor.role)) {
          return Response.json({ error: 'Administrator or approved company manager required' }, { status: 403 });
        }
        const lat = body.pickup_lat, lng = body.pickup_lng;
        const name = clean(body.pickup_name, 120);
        if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) ||
            Math.abs(lat) > 90 || Math.abs(lng) > 180 || !name) {
          return Response.json({ error: 'Choose a valid pickup point and give it a name' }, { status: 400 });
        }
        const { people } = await loadPeople(base44, companyFilter);
        const person = people.find((p) => p.key === body.person_key && p.type === 'staff');
        if (!person) return Response.json({ error: 'Passenger not found' }, { status: 404 });
        const patch = { pickup_name: name, pickup_lat: lat, pickup_lng: lng };
        const email = String(person.email || '').trim().toLowerCase();
        const contacts = person.company_id && email
          ? (await sr.Contact.filter({ company_id: person.company_id }, '-updated_date', 2000))
              .filter((c) => c.company_id === person.company_id && ['staff', 'passenger'].includes(c.type || 'passenger') &&
                String(c.email || '').trim().toLowerCase() === email)
          : [];
        const accountIds = new Set();
        if (person.source === 'user') {
          const account = await sr.User.get(person.id);
          if (!['staff', 'passenger'].includes(account.role)) return Response.json({ error: 'Passenger not found' }, { status: 404 });
          accountIds.add(account.id);
        } else if (email && person.company_id) {
          const liveIds = await approvedStaffIds(base44, person.company_id);
          const accounts = (await sr.User.filter({ email: person.email }, '-updated_date', 5))
            .concat(email !== person.email ? await sr.User.filter({ email }, '-updated_date', 5) : []);
          for (const account of accounts) {
            if (liveIds.has(account.id) && ['staff', 'passenger'].includes(account.role) &&
                String(account.email || '').trim().toLowerCase() === email) accountIds.add(account.id);
          }
        }
        const contactIds = new Set(contacts.map((c) => c.id));
        if (person.source === 'contact') contactIds.add(person.id);
        // Reset a previous chosen route so Plan pickups evaluates the new point.
        // Save both representations; retries safely repeat the same location.
        for (const id of accountIds) await sr.User.update(id, { ...patch, pickup_route_id: '' });
        for (const id of contactIds) await sr.Contact.update(id, patch);
        await audit(base44, actor, { action: 'update', entity: person.source === 'user' ? 'User' : 'Contact',
          record_id: person.id, page: '/admin/directory', summary: `Updated pickup for ${person.name}: ${name}` });
        const vehicle = person.vehicle_id ? await loadVehicleFor(base44, person.vehicle_id, person.company_id || companyFilter) : null;
        const delivery = vehicle ? await sendToBus(base44, actor, vehicle.id).catch(() => ({ sent: 0 })) : { sent: 0 };
        // Tell them when a pickup spot they already had is moved (a first
        // pickup is usually set with them there, on a sign-up day).
        const had = person.pickup_lat != null && person.pickup_lng != null;
        const moved = had && (Math.abs(person.pickup_lat - lat) > 0.0002 || Math.abs(person.pickup_lng - lng) > 0.0002 || clean(person.pickup_name, 120) !== name);
        if (moved) await sendAccountEmail(base44, 'ride_changed', person.email, rideChangedEmail({ name: person.name, change: 'pickup', pickup: name }), { companyId: person.company_id || '' }).catch(() => {});
        return Response.json({ ok: true, person_key: person.key, ...patch, sent_to_bus: delivery.sent });
      }

      // Move a staff member to another bus (or take them off one).
      case 'set_bus': {
        const { people } = await loadPeople(base44, companyFilter);
        const person = people.find((p) => p.key === body.person_key);
        if (!person || person.type !== 'staff') return Response.json({ error: 'Pick a staff member first.' }, { status: 404 });
        const vehicleId = clean(body.vehicle_id, 40);
        const vehicle = vehicleId ? await loadVehicleFor(base44, vehicleId, companyFilter) : null;
        if (vehicleId && !vehicle) return Response.json({ error: 'That bus was not found' }, { status: 404 });
        if (vehicle && person.company_id && vehicle.company_id && vehicle.company_id !== person.company_id) {
          return Response.json({ error: `That bus belongs to another company` }, { status: 400 });
        }
        const patch = { vehicle_id: vehicle?.id || '', vehicle_name: vehicle?.name || '' };
        let key = person.key;
        // One person can have both a directory card (Contact) and an app
        // account (membership) in this company. Both must say the same bus, or
        // the passenger's phone and this page disagree after a change.
        const email = String(person.email || '').trim().toLowerCase();
        const liveRows = async (userId) => {
          const rows = await sr.CompanyMembership.filter({ user_id: userId, company_id: person.company_id, scope: 'passenger', active: true }, '-updated_date', 100);
          const out = [];
          const companyReads=new Map();for (const row of rows) if (row.company_id === person.company_id && await liveMembership(base44,row,companyReads)) out.push(row);
          return out;
        };
        if (person.source === 'contact') {
          await sr.Contact.update(person.id, patch);
          if (email && person.company_id) {
            const accounts = (await sr.User.filter({ email: person.email }, '-updated_date', 5).catch(() => []))
              .concat(email !== person.email ? await sr.User.filter({ email }, '-updated_date', 5).catch(() => []) : [])
              .filter((u) => String(u.email || '').trim().toLowerCase() === email);
            for (const account of accounts) for (const row of await liveRows(account.id)) await sr.CompanyMembership.update(row.id, patch);
          }
        } else {
          // Keep the email account as the canonical identity: its existing
          // card and protected credentials stay linked when assigning a bus.
          const membership = await liveRows(person.id);
          if(!membership.length)return Response.json({error:'Approved passenger membership required'},{status:403});
          for(const row of membership)await sr.CompanyMembership.update(row.id,patch);
          if (email && person.company_id) {
            const cards = (await sr.Contact.filter({ company_id: person.company_id }, '-updated_date', 2000))
              .filter((c) => c.company_id === person.company_id && String(c.email || '').trim().toLowerCase() === email);
            for (const c of cards) await sr.Contact.update(c.id, patch);
          }
        }
        await audit(base44, user, { action: 'update', entity: 'Contact', record_id: person.id, summary: vehicle ? `${person.name} now rides ${vehicle.name}` : `${person.name} removed from ${person.assigned_vehicle || 'their bus'}` });
        const delivery = vehicle ? await sendToBus(base44, user, vehicle.id).catch(() => ({ sent: 0 })) : { sent: 0 };
        // Tell them their bus changed (or that they were taken off it).
        if ((vehicle?.id || '') !== (person.vehicle_id || '')) {
          const change = vehicle ? 'bus' : 'bus_removed';
          await sendAccountEmail(base44, 'ride_changed', person.email, rideChangedEmail({ name: person.name, change, bus: vehicle?.name || '', oldBus: person.assigned_vehicle || '' }), { companyId: person.company_id || vehicle?.company_id || '' }).catch(() => {});
        }
        return Response.json({ ok: true, person_key: key, sent_to_bus: delivery.sent });
      }

      case 'send_to_bus': {
        const vehicle = await loadVehicleFor(base44, clean(body.vehicle_id, 40), companyFilter);
        if (!vehicle) return Response.json({ error: 'Bus not found' }, { status: 404 });
        return Response.json({ ok: true, ...(await sendToBus(base44, user, vehicle.id)) });
      }

      // Sign-up day at a hotel (Admin → Sign-up day), for the same people:
      // admins, and a hotel's own approved manager for that hotel only.
      case 'signup_remove': case 'signup_state': case 'signup_claim': case 'signup_app': case 'signup_add': case 'signup_import': case 'signup_invite': case 'signup_edit': case 'signup_start_day': case 'signup_end_day': case 'signup_history':
        return await signupDay(base44, user, body, { companyFilter, loadPeople, linkedStaffIds: approvedStaffIds, audit });

      default:
        return Response.json({ error: 'Unknown action' }, { status: 400 });
    }
  } catch (e) {
    const status = e?.status ?? e?.response?.status ?? e?.originalError?.response?.status;
    if (status === 429) {
      const upstream = e?.originalError?.response?.headers ?? e?.response?.headers;
      const retryAfter = upstream?.get?.('retry-after') ?? upstream?.['retry-after'];
      return Response.json({ error: 'Rate limit exceeded. Please wait and try again.' }, {
        status: 429,
        headers: { 'Retry-After': String(retryAfter || 30) },
      });
    }
    return Response.json({ error: e?.message || 'Something went wrong' }, { status: 500 });
  }
}