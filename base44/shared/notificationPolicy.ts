import { inQuietHours } from './quietHours.ts';

// Who gets which notification, as chosen in Admin → Notifications and by
// passengers themselves in their app.
//
// Every email and phone alert the app sends passes through here just before
// it goes out. An administrator can switch each kind off, switch it off for a
// whole company, or leave particular people out; passengers can turn their own
// alerts off. Nothing else about who is eligible changes (the sender still
// decides that from roles, companies and buses). Every send is written to the
// NotificationLog so an administrator can see what went out and to whom.
//
// Settings are read fresh on every send. If they can't be read, the alert goes
// out as it always did: a settings hiccup must never silence an alert.

// The catalog the admin tab shows. `audiences` says whose names to list under
// "Who gets it"; `locked` alerts can't be switched off and always reach
// somebody, even if every name was unticked. `perCompany` kinds are about one
// company's buses and can be switched off company by company. `selfService`
// kinds are ones passengers may turn off for themselves. `quiet` kinds are held
// back during a person's quiet hours (shared/quietHours.ts); ride alerts never are.
export const NOTIFICATION_TYPES = [
  { key:'job_progress',channel:'push',label:'Job progress',when:'Driver accepts a job, arrives, confirms pickup or drop-off, or completes it.',audiences:['admin'],perCompany:true },
  { key: 'return_pickup_push', channel: 'push', label: 'Going home: company pickup', when: 'Your assigned bus approaches or arrives at the company for the return journey.', audiences: ['passenger'], perCompany: true, selfService: true, passengerLabel: 'Going home: company pickup', passengerWhen: 'A phone alert when my bus is near or at work to take me home.' },
  { key: 'return_pickup_email', channel: 'email', label: 'Going home: company pickup (email)', when: 'Your assigned bus approaches or arrives at the company for the return journey.', audiences: ['passenger'], perCompany: true, selfService: true, passengerLabel: 'Going home: company pickup (email)', passengerWhen: 'An email when my bus is near or at work to take me home.' },

  { key: 'booking_request', channel: 'email', label: 'Website ride request', when: 'Someone asks for a ride on the website (mcsweenstransport.com).', audiences: ['admin'] },
  { key: 'passenger_case', channel: 'email', label: 'Passenger request or problem', when: 'A passenger asks for a change (time, pickup, cancelling a ride) or reports a problem in the app. Answer it in Passenger support.', audiences: ['admin'] },
  { key: 'case_update', channel: 'push', quiet: true, label: 'Reply to my request', when: 'The office replies to a passenger\'s request or changes its status. Goes to that passenger\'s phone.', audiences: ['passenger'], perCompany: true, selfService: true, passengerLabel: 'Replies to my requests', passengerWhen: 'A phone alert when the office answers one of your requests.' },
  { key: 'case_update_email', channel: 'email', label: 'Reply to my request (email)', when: 'The office replies to a passenger\'s request or changes its status. Goes to that passenger by email.', audiences: ['passenger'], perCompany: true, selfService: true, passengerLabel: 'Replies to my requests (email)', passengerWhen: 'An email when the office answers one of your requests.' },
  { key: 'ride_confirmed', channel: 'push', label: 'Boarding and exit confirmed', when: 'A passenger\'s card, QR or code tap on the boarding tablet is recorded: "Boarding confirmed" or "Exit confirmed". Goes to that passenger\'s phone. Not sent for taps a tablet saved offline and sent later.', audiences: ['passenger'], perCompany: true, selfService: true, passengerLabel: 'Boarding and exit confirmed', passengerWhen: 'A phone alert when your tap on the bus is recorded.' },
  { key: 'company_job_request', channel: 'email', label: 'Company job request', when: 'A company asks for a job (an airport pickup, a transfer…) from its portal.', audiences: ['admin'] },
  { key: 'sign_in_email', channel: 'email', label: 'Sign-in emails', when: 'Sign-up codes, password reset links and invitations, sent the moment someone asks for one through Resend.', audiences: [], locked: true },
  { key: 'booking_reply', channel: 'email', label: 'Replies to ride requests', when: 'Whoever asked for a ride, on the website or from a company portal, is told it arrived, was confirmed (with their tracking link), was declined or was cancelled.', audiences: [], locked: true },
  { key: 'account_created', channel: 'email', label: 'New account created', when: 'A newly created account completes its first verified sign-in, including Google and Apple.', audiences: ['admin'] },
  { key: 'welcome', channel: 'email', label: 'Welcome email', when: 'A newly created account completes its first verified sign-in. Goes to that person, with the next steps for setting up the app.', audiences: ['passenger', 'company', 'mechanic', 'admin'] },
  { key: 'signup_invite', channel: 'email', label: 'Sign-up day setup email', when: 'Someone is added on a sign-up day with an email address, or the office sends it again. Goes to that person: a personal link that sets up the app and joins them to their company. It only works with that email address.', audiences: ['passenger'], perCompany: true },
  { key: 'password_changed', channel: 'email', label: 'Password changed', when: 'A password is changed with a reset link, a driver changes their own, or the office resets a driver\'s. Goes to that person (drivers only if their record has a real email address). Never includes the password.', audiences: ['passenger', 'driver', 'company', 'mechanic', 'admin'] },
  { key: 'card_update', channel: 'email', label: 'Bus card changes', when: 'The office issues, replaces, pauses, stops or switches back on someone\'s bus card. Goes to the card holder, showing only the last four characters of the card.', audiences: ['passenger', 'driver'], perCompany: true },
  { key: 'card_expiring', channel: 'email', label: 'Bus card ending soon', when: 'Once, 14 days before a bus card\'s end date (checked each morning with the maintenance reminders). Goes to the card holder.', audiences: ['passenger', 'driver'], perCompany: true },
  { key: 'ride_changed', channel: 'email', label: 'Bus or pickup changed by the office', when: 'The office moves a passenger to another bus, takes them off a bus, or moves a pickup spot they already had. Goes to that passenger.', audiences: ['passenger'], perCompany: true },
  { key: 'access_given', channel: 'email', label: 'Office access given', when: 'Someone is made an administrator, company manager or mechanic, or given a custom role. Goes to that person.', audiences: ['admin', 'company', 'mechanic'] },
  { key: 'driver_account', channel: 'email', label: 'Driver app account created', when: 'The office creates a driver\'s phone app account. Goes to the driver (only if their record has a real email): their username and how to sign in, never the password.', audiences: ['driver'] },
  { key: 'new_sign_in', channel: 'email', label: 'New sign-in', when: 'An account signs in on a phone or browser it hasn\'t used before. Not for an account\'s first device or its first day, and not for the same kind of phone or browser again (cleared browser data). Goes to that person.', audiences: ['passenger', 'driver', 'company', 'mechanic', 'admin'] },
  { key: 'sos', channel: 'push', label: 'SOS alert', when: 'A driver holds the SOS button on the bus tablet.', audiences: ['admin'], locked: true },
  { key: 'chat_message', channel: 'push', quiet: true, label: 'Chat messages', when: 'Someone posts in a bus chat: passengers, drivers, managers, mechanics or dispatch.', audiences: ['admin', 'company', 'mechanic', 'passenger', 'driver'], perCompany: true, selfService: true, passengerLabel: 'Messages in my bus chat', passengerWhen: 'A phone alert when someone posts in your bus\'s chat.' },
  { key: 'stop_ahead', channel: 'push', label: 'Bus one stop away', when: 'A bus leaves the stop before a passenger\'s favourite stop. Passengers also switch this on or off themselves, where they choose their pickup stop.', audiences: ['passenger'], perCompany: true },
  { key: 'bus_approaching_push', channel: 'push', label: 'Your bus is approaching', when: 'Dispatch, a manager or the driver tablet tells a passenger their bus is near.', audiences: ['passenger'], perCompany: true, selfService: true, passengerLabel: 'My bus is approaching', passengerWhen: 'A phone alert when the office or driver says your bus is near.' },
  { key: 'schedule_changed', channel: 'push', quiet: true, label: 'Bus times changed', when: 'An administrator or company manager presses "Tell staff" in Staff schedule after changing shifts or bus times. Goes to each staff member whose next two weeks changed.', audiences: ['passenger'], perCompany: true, selfService: true, passengerLabel: 'My bus times changed', passengerWhen: 'A phone alert when the office changes my shifts or bus times.' },
  { key: 'bus_late', channel: 'push', label: 'Bus running late', when: 'A staff run is 10 or more minutes past its time and its bus hasn\'t set off (no driver shift open). Goes once to the passengers booked on that run. Passengers also switch this on or off themselves.', audiences: ['passenger'], perCompany: true, selfService: true, passengerLabel: 'My bus is running late', passengerWhen: 'A phone alert when my bus hasn\'t set off 10 minutes after its time.' },
  { key: 'pickup_moved', channel: 'push', label: 'Pickup moved by the driver', when: 'A driver moves a pickup on the bus road to where the bus can stop. Goes to the passengers who meet there.', audiences: ['passenger'], perCompany: true },
  { key: 'driver_problem', channel: 'push', label: 'Driver problem report', when: 'A driver reports a problem from the driver phone app.', audiences: ['admin'], perCompany: true },
  { key: 'walkaround_problem', channel: 'push', label: 'Walk-around problem', when: 'A driver\'s walk-around check finds something wrong.', audiences: ['admin'], perCompany: true },
  { key: 'driver_request', channel: 'push', label: 'Day-off and swap requests', when: 'A driver asks for a day off or a shift swap.', audiences: ['admin'], perCompany: true },
  { key: 'request_decision', channel: 'push', label: 'Request answered', when: 'A day-off or swap request is approved or declined. Goes to that driver\'s phone.', audiences: ['driver'], perCompany: true },
  { key: 'driver_expense', channel: 'push', label: 'Driver expenses', when: 'A driver sends an expense (fuel, toll, parking…) from the driver phone app.', audiences: ['admin'], perCompany: true },
  { key: 'expense_decision', channel: 'push', label: 'Expense answered', when: 'An expense is approved or declined. Goes to that driver\'s phone.', audiences: ['driver'], perCompany: true },
  { key: 'crash_alert', channel: 'email', label: 'Crash alert', when: 'A screen in the app crashes. At most five emails an hour.', audiences: ['admin'] },
  { key: 'platform_alert', channel: 'email', label: 'IT dashboard alerts', when: 'The owner\'s IT dashboard finds a problem (quiet tablets, error spikes, a service down, a bill due) or sends its weekly summary. Goes only to main admins and IT support.', audiences: ['admin'] },
  { key: 'hotel_report', channel: 'email', label: 'Monthly hotel report', when: 'A hotel\'s month of staff transport (rides, runs on time, no-shows, SOS and problems), sent from Staff schedule → Monthly report, or by itself on the 1st to hotels set to Send every month.', audiences: [], perCompany: true },
  { key: 'document_expiry', channel: 'email', label: 'Documents ending soon', when: 'Each morning: drivers\' licences, badges and insurance, and buses\' insurance, licence, fitness and hire permit that reach 30 days, 7 days or their expiry date. One email to the admins, each paper once per stage.', audiences: ['admin'] },
  { key: 'morning_briefing', channel: 'email', label: 'Morning briefing', when: 'Every morning at 6:30: today\'s jobs and first pickup, drivers due, and what needs attention (late jobs, buses out of service, services overdue, bookings waiting). The same figures as the office TV\'s Briefing screen.', audiences: ['admin'] },
  { key: 'weekly_report', channel: 'email', label: 'Weekly report', when: 'Once a week: trips, incidents, faults and maintenance.', audiences: ['admin'] },
  { key: 'maintenance_due', channel: 'email', label: 'Maintenance due', when: 'Servicing is due soon or overdue. Managers hear about their own company; mechanics about jobs assigned to them.', audiences: ['admin', 'company', 'mechanic'], perCompany: true },
  { key: 'inspection_reminder', channel: 'email', label: 'Inspection reminder', when: 'A recurring inspection is due soon or overdue.', audiences: ['admin', 'mechanic'] },
  { key: 'bus_approaching_email', channel: 'email', label: 'Your bus is approaching', when: 'Dispatch, a manager or the driver tablet tells a passenger their bus is near.', audiences: ['passenger'], perCompany: true, selfService: true, passengerLabel: 'My bus is approaching (email)', passengerWhen: 'An email when the office or driver says your bus is near.' },
];
export const QUIET_KEYS = new Set(NOTIFICATION_TYPES.filter((t) => t.quiet).map((t) => t.key));
export const NOTIFICATION_KEYS = new Set(NOTIFICATION_TYPES.map((t) => t.key));

const ntfNorm = (value) => String(value || '').trim().toLowerCase();
const NTF_LOG_RECIPIENTS = 50;

export async function notificationPolicy(base44, key) {
  const type = NOTIFICATION_TYPES.find((t) => t.key === key);
  let row = null;
  try { row = (await base44.asServiceRole.entities.NotificationSetting.filter({ key }, '-updated_date', 1))[0] || null; }
  catch { row = null; }
  const blocked = new Set((Array.isArray(row?.blocked_emails) ? row.blocked_emails : []).map(ntfNorm).filter(Boolean));
  const blockedCompanies = new Set(type?.perCompany && Array.isArray(row?.blocked_company_ids) ? row.blocked_company_ids.filter((id) => typeof id === 'string' && id) : []);
  return { key, locked: !!type?.locked, selfService: !!type?.selfService, quiet: !!type?.quiet, enabled: type?.locked ? true : row?.enabled !== false, blocked, blockedCompanies };
}

// Is this send switched off, either everywhere or for the company it's about?
function ntfOff(policy, companyId) {
  if (policy.locked) return false;
  return !policy.enabled || (!!companyId && policy.blockedCompanies.has(companyId));
}

// People who turned this kind off in their own app, or who are in their quiet
// hours for a kind that can wait.
async function ntfOptedOut(base44, policy, emails, now = Date.now()) {
  if (!policy.selfService || !emails.length) return new Set();
  try {
    const users = await base44.asServiceRole.entities.User.filter({ email: { $in: emails } }, '-created_date', 2000);
    const off = (u) => (Array.isArray(u.notification_opt_out) && u.notification_opt_out.includes(policy.key))
      || (policy.quiet && inQuietHours(u.quiet_hours, now));
    return new Set(users.filter(off).map((u) => ntfNorm(u.email)));
  } catch { return new Set(); }
}

// Legacy daily allowance settings. Resend now enforces its own plan limit;
// emailAllowance reports provider-managed quota and never blocks a send.
export const EMAIL_ALLOWANCE = { key: 'email_allowance', perDay: 100, spareFrom: 60, keepSpare: 40 };
// Held back once the allowance is nearly used: the admins' "new account"
// alert (they can see new accounts in Admin) and the welcome email.
export const EMAIL_CAN_WAIT = new Set(['account_created', 'welcome']);
export const EMAIL_HELD_REASON = 'Held back: most of today\'s email allowance is used, so what is left is kept for sign-up codes';

export function utcDayStart(now = Date.now()) {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime();
}

// Resend usage is informational only; its plan applies the actual sending cap.
// Older deployments without provider-managed quota keep their previous allowance.
export async function emailAllowance(base44, now = Date.now()) {
  let limited = true;
  try {
    const row = (await base44.asServiceRole.entities.NotificationSetting.filter({ key: EMAIL_ALLOWANCE.key }, '-updated_date', 1))[0];
    limited = row?.enabled !== false;
  } catch { /* unreadable: as if never changed */ }
  let usage = null;
  try { usage = await base44.asServiceRole.integrations?.Core?.EmailUsage?.(); }
  catch { usage = { known: false, quota_managed: true, services: [] }; }
  if (usage?.quota_managed) {
    const services = Array.isArray(usage.services) ? usage.services : [];
    const sentToday = services.reduce((n, x) => n + (Number(x?.sent) || 0), 0);
    return {
      limited: false, per_day: null, spare_from: null, sent_today: sentToday,
      holding: false, quota_managed: true,
      services: services.map((x) => ({ id: x.id, label: x.label, per_day: x.per_day, sent: Number(x.sent) || 0, configured: !!x.configured, full: !!x.full })),
    };
  }
  const services = usage?.known && Array.isArray(usage.services) ? usage.services : null;
  const inUse = (services || []).filter((x) => x?.configured);
  if (inUse.length) {
    const sum = (f) => inUse.reduce((n, x) => n + (Number(f(x)) || 0), 0);
    const room = sum((x) => (x.full ? 0 : Math.max(0, x.safe_limit - x.sent)));
    return {
      limited, per_day: sum((x) => x.per_day), spare_from: Math.max(0, sum((x) => x.safe_limit) - EMAIL_ALLOWANCE.keepSpare),
      sent_today: sum((x) => x.sent), left: room, holding: limited && room <= EMAIL_ALLOWANCE.keepSpare,
      services: services.map((x) => ({ id: x.id, label: x.label, per_day: x.per_day, sent: x.sent, configured: !!x.configured, full: !!x.full })),
    };
  }
  const since = utcDayStart(now);
  let sentToday = 0, known = true;
  try {
    const rows = await base44.asServiceRole.entities.NotificationLog.filter({ channel: 'email' }, '-created_date', 500);
    for (const row of rows) {
      const at = Date.parse(row.created_date || row.sent_at || '');
      if (Number.isFinite(at) && at >= since) sentToday += Number(row.sent) || 0;
    }
  } catch { known = false; }
  return {
    limited, per_day: EMAIL_ALLOWANCE.perDay, spare_from: EMAIL_ALLOWANCE.spareFrom,
    sent_today: sentToday, holding: limited && known && sentToday >= EMAIL_ALLOWANCE.spareFrom,
  };
}

// Writes one line to the Recent list. Never throws, never blocks the alert.
export async function recordNotification(base44, entry) {
  const { key, channel, title = '', recipients = [], sent = 0, failed = 0, skipped = 0, off = false, error = '', company_id = '' } = entry;
  if (!off && !sent && !failed && !skipped) return; // nobody was due this one
  const status = off ? 'off' : failed && !sent ? 'failed' : failed ? 'partial' : sent ? 'sent' : 'held';
  try {
    await base44.asServiceRole.entities.NotificationLog.create({
      key, channel, title: String(title || '').slice(0, 200),
      recipients: recipients.slice(0, NTF_LOG_RECIPIENTS), recipient_count: recipients.length,
      sent, failed, skipped, status, error: String(error || '').slice(0, 300),
      company_id: company_id || '', sent_at: new Date().toISOString(),
    });
  } catch { /* the log is a convenience */ }
}

// Phone alerts. `tokens` are the devices the sender picked; the people they
// belong to come from the PushToken rows. A device signed in by several people
// still gets the alert if any of them is allowed. A bus tablet's device has no
// person on it and is only held back by switching the kind off.
// `send(tokens)` does the delivery and may return { sent, failed }.
export async function pushWithPolicy(base44, key, tokens, payload, send, { companyId = '' } = {}) {
  const unique = [...new Set((tokens || []).filter((t) => typeof t === 'string' && t))];
  if (!unique.length) return { tokens: [], sent: 0 };
  const policy = await notificationPolicy(base44, key);
  const off = ntfOff(policy, companyId);
  let rows = [];
  try { rows = await base44.asServiceRole.entities.PushToken.filter({ token: { $in: unique } }, '-created_date', 2000); }
  catch { rows = []; }
  const owners = new Map();
  for (const row of rows) {
    if (!owners.has(row.token)) owners.set(row.token, new Set());
    if (row.email) owners.get(row.token).add(ntfNorm(row.email));
  }
  const optedOut = off ? new Set() : await ntfOptedOut(base44, policy, [...new Set(rows.map((r) => ntfNorm(r.email)).filter(Boolean))]);
  const allowedEmail = (email) => !policy.blocked.has(email) && !optedOut.has(email);
  const allowedToken = (token) => {
    const emails = [...(owners.get(token) || [])];
    return !emails.length || emails.some(allowedEmail);
  };
  let chosen = off ? [] : unique.filter(allowedToken);
  const fallback = policy.locked && !chosen.length;
  if (fallback) chosen = unique; // never silence a locked alert
  const recipientsOf = (list) => {
    const out = new Set();
    for (const token of list) {
      const emails = [...(owners.get(token) || [])].filter((email) => fallback || allowedEmail(email));
      if (emails.length) emails.forEach((email) => out.add(email)); else out.add('bus tablet');
    }
    return [...out];
  };
  let sent = 0, failed = 0, error = '';
  if (chosen.length) {
    try {
      const result = await send(chosen);
      if (result && typeof result.sent === 'number') { sent = result.sent; failed = Math.max(0, chosen.length - result.sent); error = result.error || ''; }
      else sent = chosen.length;
    } catch (e) { failed = chosen.length; error = e?.message || 'Push failed'; }
  }
  await recordNotification(base44, {
    key, channel: 'push', title: payload?.title, recipients: recipientsOf(chosen),
    sent, failed, skipped: unique.length - chosen.length, off, error, company_id: companyId,
  });
  return { tokens: chosen, sent };
}

// Emails. `recipients` are { email, ... } objects; `sendOne(recipient)` sends
// one email and throws if it fails. Returns one result per address.
export async function emailWithPolicy(base44, key, recipients, sendOne, { title = '', companyId = '' } = {}) {
  const policy = await notificationPolicy(base44, key);
  const off = ntfOff(policy, companyId);
  const unique = [];
  const seen = new Set();
  for (const recipient of recipients || []) {
    const email = ntfNorm(recipient?.email);
    if (!email || seen.has(email)) continue;
    seen.add(email);
    unique.push([email, recipient]);
  }
  const optedOut = off ? new Set() : await ntfOptedOut(base44, policy, unique.map(([email]) => email));
  // Nearly out of today's emails: the kinds that can wait aren't sent.
  const held = !off && unique.length > 0 && EMAIL_CAN_WAIT.has(key) && (await emailAllowance(base44)).holding;
  const results = [];
  const delivered = [];
  let sent = 0, failed = 0, skipped = 0, error = held ? EMAIL_HELD_REASON : '';
  for (const [email, recipient] of unique) {
    if (off || held || policy.blocked.has(email) || optedOut.has(email)) { skipped++; results.push({ to: recipient.email, ok: false, skipped: true }); continue; }
    try {
      const result = await sendOne(recipient);
      if (result?.skipped === true) { skipped++; results.push({to:recipient.email,ok:false,skipped:true}); continue; }
      sent++; delivered.push(email); results.push({ to: recipient.email, ok: true });
    }
    catch (e) { failed++; error = e?.message || 'Email failed'; delivered.push(email); results.push({ to: recipient.email, ok: false, error }); }
  }
  await recordNotification(base44, { key, channel: 'email', title, recipients: delivered, sent, failed, skipped, off: off && unique.length > 0, error, company_id: companyId });
  return { results, sent, failed, skipped, enabled: !off, held };
}
