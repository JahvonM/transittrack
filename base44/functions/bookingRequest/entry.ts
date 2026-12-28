import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { forOperator, operatorAdmins } from '../../shared/operators.ts';
import { reserveAttempt } from '../../shared/atomicOps.ts';
import { emailWithPolicy } from '../../shared/notificationPolicy.ts';
import { issueVisitorLink, sha256Hex } from '../../shared/visitorLinks.ts';
import { riderMembershipLive } from '../../shared/routeRiders.ts';

// Rides asked for on the public website (mcsweenstransport.com/book), and
// dispatch's answers to them. Nothing is booked until dispatch confirms:
// a request waits in Admin → Jobs → Requests, dispatch makes the job (time,
// bus, price), and the customer is emailed, with their tracking link once the
// job has a bus.
//
//   { action: 'request', ...form }               anyone; checked and rate-limited -> { ok }
//   { action: 'confirm', request_id, trip_id }   admins: customer emailed
//   { action: 'decline', request_id, reason }    admins: customer emailed
//   { action: 'spam', request_id }               admins: closed, nobody emailed
//   { action: 'send_tracking', trip_id }         admins: a fresh tracking link emailed
//   { action: 'cancel_notice', trip_id, reason } admins, after cancelling a job: whoever
//                                                asked for it (the website or company
//                                                request it came from, else the job's
//                                                client) is emailed that it's cancelled
//   { action: 'company_request', ...form }       a company account: a job asked for
//                                                from its portal; dispatch is emailed
//   { action: 'company_requests' }               a company account: its own requests
//
// A job made from a company's request is shared with that company: it shows
// in the company's portal, with the bus's location while the job is under way.

export const SERVICES: Record<string, string> = {
  airport_pickup: 'Airport pickup',
  airport_dropoff: 'Airport drop-off',
  hotel_tour: 'Island tour',
  transfer: 'Transfer',
  staff_run: 'Staff transport',
};
const AIRPORT = new Set(['airport_pickup', 'airport_dropoff']);
const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,24}$/i;
const PHONE = /^\+?[\d\s().-]{6,24}$/;
const FLIGHT = /^[A-Z0-9][A-Z0-9 -]{1,11}$/i;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const APP = 'https://app.mcsweenstransport.com';
const ZONE = 'America/Grenada';

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status: number, error: string) => { throw Object.assign(new Error(error), { status }); };
const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() : '');
function field(body: any, key: string, label: string, min: number, max: number) {
  const value = clean(body?.[key]);
  if (value.length < min) fail(400, min > 1 ? `Please fill in ${label}.` : `Please add ${label}.`);
  if (value.length > max) fail(400, `${label[0].toUpperCase()}${label.slice(1)} is too long.`);
  return value;
}
function count(value: unknown, label: string, min: number, max: number, fallback: number) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) fail(400, `Please give a number of ${label} from ${min} to ${max}.`);
  return n;
}

// The form, checked. Throws a 400 with a message the customer can act on.
export function readRequest(body: any, now = Date.now()) {
  const service = String(body?.service || '');
  if (!Object.hasOwn(SERVICES, service)) fail(400, 'Please choose the kind of ride.');
  const at = Date.parse(String(body?.requested_time || ''));
  if (!Number.isFinite(at)) fail(400, 'Please choose the date and time.');
  if (at < now + 60 * 60_000) fail(400, 'Please choose a time at least an hour from now. For a ride sooner than that, message us on WhatsApp.');
  if (at > now + 366 * 86400_000) fail(400, 'Please choose a date within the next year.');
  const notes = clean(body?.notes);
  if (notes.length > 1000) fail(400, 'Your note is too long.');
  const email = clean(body?.email).toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) fail(400, 'Please check your email address.');
  const phone = clean(body?.phone);
  if (!PHONE.test(phone)) fail(400, 'Please check your phone number.');
  const flight = clean(body?.flight_number).toUpperCase();
  if (flight && (!AIRPORT.has(service) || !FLIGHT.test(flight))) fail(400, 'Please check the flight number.');
  return {
    service,
    requested_time: new Date(at).toISOString(),
    pickup: field(body, 'pickup', 'where to pick you up', 2, 160),
    dropoff: field(body, 'dropoff', 'where you are going', 2, 160),
    guests: count(body?.guests, 'passengers', 1, 60, 1),
    luggage: count(body?.luggage, 'bags', 0, 100, 0),
    flight_number: flight,
    name: field(body, 'name', 'your name', 2, 80),
    phone,
    email,
    notes,
  };
}

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
export function grenadaTime(iso: string) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleString('en-GB', { timeZone: ZONE, weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true });
}
// A plain, readable email: a heading, a few lines, a table of details, and
// at most one button.
const WEBSITE_FOOTER = 'You\'re getting this because a ride was requested with this email address on mcsweenstransport.com.';
const COMPANY_FOOTER = 'You\'re getting this because your company account asked for this ride in the McSween Transport app.';
const CLIENT_FOOTER = 'You\'re getting this because this ride was booked for you with McSween Transport.';
export function emailHtml({ heading, lines = [], rows = [], button = null, footer = WEBSITE_FOOTER }: { heading: string; lines?: string[]; rows?: [string, string][]; button?: { label: string; url: string } | null; footer?: string }) {
  // The McSween look (navy and gold, the logo on top), as in accountEmails.ts.
  const table = rows.filter(([, v]) => v).map(([k, v]) => `<tr><td valign="top" style="padding:9px 16px 9px 0;border-top:1px solid #e6e9ee;font-size:13px;color:#5e6b78;white-space:nowrap">${esc(k)}</td><td style="padding:9px 0;border-top:1px solid #e6e9ee;font-size:15px;color:#1b2430">${esc(v)}</td></tr>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"></head><body style="margin:0;padding:0;background:#eef1f5;font-family:Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eef1f5"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #dde2e8">
<tr><td style="padding:18px 24px 14px"><a href="https://mcsweenstransport.com"><img src="https://mcsweenstransport.com/email/signature-logo.png" width="120" height="58" alt="Mc Sween's Transport and Reside Co." style="display:block;width:120px;height:58px;border:0"></a></td></tr>
<tr><td style="height:4px;line-height:4px;font-size:0;background:#eab12c">&nbsp;</td></tr>
<tr><td style="padding:24px 24px 8px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#01204f">${esc(heading)}</h1>
${lines.map((l) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#1b2430">${esc(l)}</p>`).join('')}
${table ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 16px;width:100%;border-bottom:1px solid #e6e9ee">${table}</table>` : ''}
${button ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 6px"><tr><td style="background:#01204f;border-radius:10px"><a href="${esc(button.url)}" style="display:inline-block;padding:13px 22px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none">${esc(button.label)}</a></td></tr></table>` : ''}
</td></tr>
<tr><td style="padding:16px 24px 22px"><p style="margin:0;padding-top:14px;border-top:1px solid #e6e9ee;font-size:12px;line-height:1.5;color:#5e6b78">Mc Sween's Transport and Reside Co., Grenada. ${esc(footer)}</p></td></tr>
</table></td></tr></table></body></html>`;
}
const detailRows = (r: any): [string, string][] => [
  ['Ride', SERVICES[r.service] || 'Ride'],
  ['When', grenadaTime(r.requested_time)],
  ['Pickup', r.pickup],
  ['Drop-off', r.dropoff],
  ['Passengers', r.guests ? String(r.guests) : ''],
  ['Bags', r.luggage ? String(r.luggage) : ''],
  ['Flight', r.flight_number || ''],
];

// To the customer. Logged like every other email (Admin → Notifications);
// these replies can't be switched off. Throws when it couldn't be sent.
async function send(base44: any, to: string, subject: string, body: string) {
  const result = await emailWithPolicy(base44, 'booking_reply', [{ email: to }],
    () => base44.asServiceRole.integrations.Core.SendEmail({ to, subject, body, from_name: 'McSween Transport' }), { title: subject });
  if (!result?.sent) throw new Error('The email could not be sent');
}
function clientAddress(req: Request) {
  const forwarded = req.headers.get('x-forwarded-for') || '';
  return (req.headers.get('cf-connecting-ip') || forwarded.split(',')[0] || 'unknown').trim().slice(0, 64);
}
async function admin(base44: any) {
  const user = await base44.auth.me().catch(() => null);
  if (user?.role !== 'admin') fail(user ? 403 : 401, user ? 'Administrators only' : 'Please sign in');
  return user;
}
async function openRequest(db: any, id: unknown) {
  if (typeof id !== 'string' || !ID.test(id)) fail(400, 'Choose a request');
  const row = await db.BookingRequest.get(id).catch((e: any) => { if ((e?.status ?? e?.response?.status) === 404) return null; throw e; });
  if (!row) fail(404, 'That request was not found');
  return row;
}

// The signed-in company account and the company it is approved for.
async function companyAccount(base44: any) {
  const db = base44.asServiceRole.entities;
  const session = await base44.auth.me().catch(() => null);
  if (!session) fail(401, 'Please sign in');
  const user = await db.User.get(session.id).catch(() => null);
  if (!user || user.id !== session.id) fail(401, 'Please sign in');
  if (user.role !== 'company') fail(403, 'For company accounts only');
  const rows = await db.CompanyMembership.filter({ user_id: user.id, active: true }, '-updated_date', 20);
  for (const row of rows) {
    if (row.scope !== 'manager') continue;
    // Admin-approved, or made with the company's current code and not expired.
    if ((row.code_hash || row.expires_at) && !(Date.parse(row.expires_at) > Date.now() && await riderMembershipLive(db, row))) continue;
    const company = await db.Company.get(row.company_id).catch(() => null);
    if (company) return { user, company };
  }
  return fail(403, 'Your company access needs administrator approval');
}

// A company's job request: the website form's checks, with the guest's name
// in place of the customer's and the account's own email for the replies.
export function readCompanyRequest(body: any, user: any, company: any, now = Date.now()) {
  if (clean(body?.name).length < 2) fail(400, 'Please add the guest\'s name.');
  const phone = clean(body?.phone) || clean(company?.phone) || clean(user?.phone);
  if (!phone) fail(400, 'Please add a phone number we can call about this job.');
  return readRequest({ ...body, phone, email: user?.email }, now);
}
const COMPANY_REQUEST_FIELDS = ['id', 'created_date', 'service', 'requested_time', 'pickup', 'dropoff', 'guests', 'luggage', 'flight_number', 'name', 'phone', 'notes', 'status', 'decline_reason', 'trip_id'];

export default async function (req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const base44 = createClientFromRequest(req), all = base44.asServiceRole.entities;
    const action = body?.action;

    if (action === 'request') {
      // Bots: a hidden field people never see, and a form sent faster than a
      // person could fill it in. They get a normal answer and nothing is kept.
      if (clean(body.website) || Number(body.form_ms) < 3000) return json({ ok: true });
      const data = readRequest(body);
      const ip = await sha256Hex('booking-ip:' + clientAddress(req));
      if (!(await reserveAttempt(base44, 'booking-ip:' + ip, 5, 3600_000))
        || !(await reserveAttempt(base44, 'booking-email:' + data.email, 3, 3600_000))
        || !(await reserveAttempt(base44, 'booking-all', 60, 3600_000))) {
        return json({ error: 'Too many requests from here. Please try again later, or message us on WhatsApp.' }, 429);
      }
      const row = await all.BookingRequest.create({ ...data, status: 'new' });
      const service = SERVICES[data.service];
      try {
        // Anyone can type any email address on the form, so this first email
        // holds nothing they typed: only the kind of ride and the time. The
        // details go to dispatch, and back to the customer once confirmed.
        await send(base44, data.email, 'We have your ride request', emailHtml({
          heading: 'Thanks. We have your ride request.',
          lines: ['We will email you to confirm the time and the price. Nothing is booked until then.', 'If anything changes, reply on WhatsApp or send a new request.', 'If you didn\'t ask for a ride, you can ignore this email.'],
          rows: [['Ride', service], ['When', grenadaTime(data.requested_time)]],
        }));
      } catch (e) { console.error('[booking] customer email failed', (e as Error)?.message); }
      try {
        // The admins of the operator the request belongs to (the website's go to
        // McSween Transport, a company's to that company's operator).
        const admins = await operatorAdmins(all, row.operator_id || '');
        const subject = `New ride request: ${service}, ${grenadaTime(data.requested_time)}`;
        const html = emailHtml({
          heading: `${data.name} asked for a ride`,
          lines: ['Open Jobs → Requests to make the job, or to decline it.'],
          rows: [...detailRows(data), ['Phone', data.phone], ['Email', data.email], ['Note', data.notes]],
          button: { label: 'Open requests', url: `${APP}/admin/trips` },
        });
        await emailWithPolicy(base44, 'booking_request', admins,
          (a: any) => base44.asServiceRole.integrations.Core.SendEmail({ to: a.email, subject, body: html, from_name: 'McSween Transport' }), { title: subject });
      } catch (e) { console.error('[booking] admin email failed', (e as Error)?.message); }
      return json({ ok: true, id: row.id });
    }

    if (action === 'company_request') {
      const { user, company } = await companyAccount(base44);
      const data = readCompanyRequest(body, user, company);
      if (!(await reserveAttempt(base44, 'company-request:' + user.id, 20, 3600_000))) {
        return json({ error: 'Too many requests in the last hour. Please call us instead.' }, 429);
      }
      const row = await all.BookingRequest.create({ ...data, status: 'new', company_id: company.id, company_name: company.name || '', requested_by_id: user.id });
      const service = SERVICES[data.service];
      const asker = user.display_name || user.full_name || user.email;
      try {
        // The admins of the operator the request belongs to (the website's go to
        // McSween Transport, a company's to that company's operator).
        const admins = await operatorAdmins(all, row.operator_id || '');
        const subject = `Job request from ${company.name || 'a company'}: ${service}, ${grenadaTime(data.requested_time)}`;
        const html = emailHtml({
          heading: `${company.name || 'A company'} asked for a job`,
          lines: ['Open Jobs → Requests to make the job, or to decline it. The job will show in their portal, with the bus while it is on the way.'],
          rows: [...detailRows(data), ['Guest', data.name], ['Asked by', asker], ['Phone', data.phone], ['Email', data.email], ['Note', data.notes]],
          button: { label: 'Open requests', url: `${APP}/admin/trips` },
          footer: 'You\'re getting this because a company asked for a job in the McSween Transport app.',
        });
        await emailWithPolicy(base44, 'company_job_request', admins,
          (a: any) => base44.asServiceRole.integrations.Core.SendEmail({ to: a.email, subject, body: html, from_name: 'McSween Transport' }), { title: subject });
      } catch (e) { console.error('[booking] company request email failed', (e as Error)?.message); }
      try {
        await send(base44, data.email, 'We have your job request', emailHtml({
          heading: 'Thanks. We have your job request.',
          lines: ['We will email you when it is confirmed. You can follow it in your company portal under Jobs.'],
          rows: [...detailRows(data), ['Guest', data.name]],
          footer: COMPANY_FOOTER,
        }));
      } catch (e) { console.error('[booking] company ack email failed', (e as Error)?.message); }
      return json({ ok: true, id: row.id });
    }

    if (action === 'company_requests') {
      const { company } = await companyAccount(base44);
      const rows = await all.BookingRequest.filter({ company_id: company.id }, '-created_date', 50);
      return json({ requests: rows.filter((r: any) => r.company_id === company.id).map((r: any) => Object.fromEntries(COMPANY_REQUEST_FIELDS.map((k) => [k, r[k] ?? null]))) });
    }

    if (action === 'confirm') {
      const user = await admin(base44);
      // Their own operator's requests and jobs only (shared/operators.ts).
      const db = forOperator(all, user);
      const row = await openRequest(db, body.request_id);
      if (row.status !== 'new') fail(409, 'This request was already answered');
      if (typeof body.trip_id !== 'string' || !ID.test(body.trip_id)) fail(400, 'Make the job first');
      const trip = await db.Trip.get(body.trip_id).catch(() => null);
      if (!trip || trip.status === 'cancelled') fail(404, 'That job was not found');
      // A company's request: the job shows in that company's portal.
      const fromCompany = !!row.company_id;
      if (fromCompany && trip.company_id === row.company_id && trip.shared_with_company !== true) await db.Trip.update(trip.id, { shared_with_company: true });
      const link = await issueVisitorLink(db, trip);
      const now = new Date().toISOString();
      await db.BookingRequest.update(row.id, { status: 'confirmed', trip_id: trip.id, handled_by: user.email, handled_at: now, ...(link ? { tracking_sent_at: now } : {}) });
      const price = Number.isFinite(Number(trip.price)) && trip.price !== null && trip.price !== '' ? `${Number(trip.price).toFixed(2)} ${trip.currency || 'XCD'}` : '';
      let emailed = true;
      try {
        await send(base44, row.email, 'Your ride is confirmed', emailHtml({
          heading: 'Your ride is confirmed',
          footer: fromCompany ? COMPANY_FOOTER : WEBSITE_FOOTER,
          lines: [
            link ? 'You can follow your ride on the way with the button below.' : 'We will email your tracking link once your ride is assigned.',
            ...(fromCompany ? ['It is also in your company portal under Jobs, with the bus on the map while it is on the way.'] : []),
          ],
          rows: [
            ['Ride', SERVICES[row.service] || 'Ride'],
            ['When', grenadaTime(trip.scheduled_time || row.requested_time)],
            ['Pickup', trip.pickup_name || row.pickup],
            ['Drop-off', trip.dropoff_name || row.dropoff],
            ['Bus', [trip.vehicle_name, trip.plate_number].filter(Boolean).join(', ')],
            ['Price', price],
          ],
          button: link ? { label: 'Track my ride', url: link.url } : null,
        }));
      } catch (e) { emailed = false; console.error('[booking] confirm email failed', (e as Error)?.message); }
      return json({ ok: true, emailed, tracking: !!link });
    }

    if (action === 'decline' || action === 'spam') {
      const user = await admin(base44);
      // Their own operator's requests and jobs only (shared/operators.ts).
      const db = forOperator(all, user);
      const row = await openRequest(db, body.request_id);
      if (row.status !== 'new') fail(409, 'This request was already answered');
      const reason = action === 'spam' ? 'spam' : clean(body.reason);
      if (reason.length > 300) fail(400, 'The reason is too long');
      await db.BookingRequest.update(row.id, { status: 'declined', decline_reason: reason, handled_by: user.email, handled_at: new Date().toISOString() });
      if (action === 'spam') return json({ ok: true, emailed: false });
      let emailed = true;
      try {
        await send(base44, row.email, 'About your ride request', emailHtml({
          heading: 'We can\'t take this ride',
          lines: [reason || 'We are not able to take this ride at that time.', 'You are welcome to send a new request for another time, or message us on WhatsApp.'],
          rows: detailRows(row),
          footer: row.company_id ? COMPANY_FOOTER : WEBSITE_FOOTER,
        }));
      } catch (e) { emailed = false; console.error('[booking] decline email failed', (e as Error)?.message); }
      return json({ ok: true, emailed });
    }

    if (action === 'cancel_notice') {
      const db = forOperator(all, await admin(base44));
      if (typeof body.trip_id !== 'string' || !ID.test(body.trip_id)) fail(400, 'Choose a job');
      const reason = clean(body.reason);
      if (reason.length > 300) fail(400, 'The reason is too long');
      const trip = await db.Trip.get(body.trip_id).catch(() => null);
      if (!trip) fail(404, 'That job was not found');
      // Only ever about a job that really is cancelled.
      if (trip.status !== 'cancelled') fail(409, 'Cancel the job first');
      const [row] = await db.BookingRequest.filter({ trip_id: trip.id }, '-created_date', 1).catch(() => []);
      let to = typeof row?.email === 'string' ? row.email : '';
      if (!to && typeof trip.client_id === 'string' && ID.test(trip.client_id)) {
        const client = await db.Client.get(trip.client_id).catch(() => null);
        to = typeof client?.email === 'string' ? client.email.trim() : '';
      }
      if (!to || !EMAIL.test(to)) return json({ ok: true, emailed: false, why: 'no_email' });
      let emailed = true;
      try {
        await send(base44, to, 'Your ride is cancelled', emailHtml({
          heading: 'Your ride is cancelled',
          lines: [reason || 'We\'re sorry, we have had to cancel this ride.', 'If you still need a ride, send a new request or message us on WhatsApp.'],
          rows: [
            ['Ride', SERVICES[trip.job_type] || SERVICES[row?.service] || 'Ride'],
            ['When', grenadaTime(trip.scheduled_time || row?.requested_time)],
            ['Pickup', trip.pickup_name || row?.pickup || ''],
            ['Drop-off', trip.dropoff_name || row?.dropoff || ''],
          ],
          footer: row ? (row.company_id ? COMPANY_FOOTER : WEBSITE_FOOTER) : CLIENT_FOOTER,
        }));
      } catch (e) { emailed = false; console.error('[booking] cancel email failed', (e as Error)?.message); }
      return json({ ok: true, emailed, to: emailed ? to : '' });
    }

    if (action === 'send_tracking') {
      const user = await admin(base44);
      // Their own operator's requests and jobs only (shared/operators.ts).
      const db = forOperator(all, user);
      if (typeof body.trip_id !== 'string' || !ID.test(body.trip_id)) fail(400, 'Choose a job');
      if (!(await reserveAttempt(base44, 'booking-tracking:' + user.id, 30, 60_000))) fail(429, 'Try again in a minute');
      const [row] = await db.BookingRequest.filter({ trip_id: body.trip_id }, '-created_date', 1);
      if (!row) fail(404, 'This job was not booked on the website');
      const trip = await db.Trip.get(body.trip_id).catch(() => null);
      const link = await issueVisitorLink(db, trip);
      if (!link) fail(409, 'Give the job a bus first');
      await send(base44, row.email, 'Track your ride', emailHtml({
        heading: 'Follow your ride',
        lines: ['Use the button below to see where your ride is on the way to you.'],
        rows: [['When', grenadaTime(trip.scheduled_time)], ['Pickup', trip.pickup_name], ['Bus', [trip.vehicle_name, trip.plate_number].filter(Boolean).join(', ')]],
        button: { label: 'Track my ride', url: link.url },
      }));
      await db.BookingRequest.update(row.id, { tracking_sent_at: new Date().toISOString() });
      return json({ ok: true, to: row.email });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (e: any) {
    const status = Number(e?.status ?? e?.response?.status);
    if (status >= 400 && status < 500) return json({ error: e.message || 'Request failed' }, status);
    console.error('[booking] failed', e?.message);
    return json({ error: 'Booking is temporarily unavailable. Please try again, or message us on WhatsApp.' }, 503);
  }
}
