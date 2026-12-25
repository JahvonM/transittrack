import { changePassengerCompany, removePassenger } from './passengerCompany.ts';
// Sign-up day (Admin → Sign-up day): a team at a hotel helps its staff get
// the app, sign in, set their pickup spot and get an NFC card. Every helper's
// phone, tablet or laptop shows the same list; this keeps who is helping whom
// and lets a helper tick "has the app".
//
// Called from nfcCards, which has already checked the caller (an admin, or
// the hotel's own approved manager) and passes its people loader. A manager
// can only ever reach their own hotel. Pickup spots and cards are saved with
// nfcCards' own set_pickup and issue actions.
//
// Actions: signup_state · signup_claim · signup_app · signup_add · signup_import · signup_invite · signup_edit · signup_start_day · signup_end_day · signup_history
//
// Setup emails: adding someone with an email address can send them a
// personal link to set up the app (signupInvites.ts); signup_invite sends
// it, or sends it again, to people on the list who haven't signed in yet.

import { sendAccountEmail, signupInviteEmail } from './accountEmails.ts';
import { INVITE_DAYS, INVITE_PURPOSE, inviteSubject, issueSignupInvite } from './signupInvites.ts';

// A helper's claim lapses after this long without being renewed, so a
// helper who walked away doesn't block the person forever.
export const SIGNUP_CLAIM_MS = 20 * 60_000;
const MAX_IMPORT = 300;
// At most this many setup emails per request (the page sends a long list in
// turns), and not again to the same person within a couple of minutes.
export const INVITES_PER_CALL = 20;
export const INVITE_GAP_MS = 2 * 60_000;

const text = (v, max = 120) => String(v ?? '').replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, max);
const emailOf = (v) => {
  const e = text(v, 160).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : '';
};
// One sign-up row per person: by email when there is one (their directory
// entry and their account then count as one), else by directory key.
export const signupRef = (p) => (emailOf(p.email) ? 'email:' + emailOf(p.email) : p.key);

const CARD = { 'Card Issued': 'issued', Expired: 'expired', Revoked: 'stopped' };
const dayTotals = (people) => {
  const counts = { total: people.length, signed_count: 0, app_count: 0, pickup_count: 0, card_count: 0, ready_count: 0 };
  for (const person of people) {
    if (person.registered) counts.signed_count++;
    if (person.app) counts.app_count++;
    if (person.pickup) counts.pickup_count++;
    if (person.card === 'issued') counts.card_count++;
    if (person.registered && person.app && person.pickup && person.card === 'issued') counts.ready_count++;
  }
  return counts;
};

export async function signupDay(base44, user, body, { companyFilter, loadPeople, linkedStaffIds, audit }) {
  const sr = base44.asServiceRole.entities;
  const asked = text(body.company_id, 60);
  if (companyFilter && asked && asked !== companyFilter) return Response.json({ error: 'You can only run sign-up days for your own company' }, { status: 403 });
  const companyId = companyFilter || asked;
  if (!companyId) return Response.json({ error: 'Pick a hotel first' }, { status: 400 });
  const company = await sr.Company.get(companyId).catch(() => null);
  if (!company) return Response.json({ error: 'Hotel not found' }, { status: 404 });
  const helperName = text(user.display_name || user.full_name || user.email || 'Helper', 80);
  const now = Date.now();

  const staffOf = async () => (await loadPeople(base44, companyId)).people.filter((p) => p.type === 'staff' && p.company_id === companyId);
  const daysOf = async () => (await sr.SignupDay.filter({ company_id: companyId }, '-started_at', 500)).filter((d) => d.company_id === companyId);
  const days = await daysOf();
  const activeDay = days.filter((d) => d.active).sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))[0] || null;
  const dayPeople = async (dayId) => (await sr.SignupDayPerson.filter({ company_id: companyId, signup_day_id: dayId }, 'person_name', 5000))
    .filter((p) => p.company_id === companyId && p.signup_day_id === dayId);
  let activeMemberRefs;
  const memberRefsOfActiveDay = async () => {
    if (!activeDay) return new Set();
    if (!activeMemberRefs) activeMemberRefs = dayPeople(activeDay.id).then((rows) => new Set(rows.map((row) => row.person_ref)));
    return activeMemberRefs;
  };
  const helps = async () => (await sr.SignupHelp.filter({ company_id: companyId }, '-updated_date', 5000))
    .filter((h) => h.company_id === companyId && (activeDay ? h.signup_day_id === activeDay.id : !h.signup_day_id));
  const fresh = (h) => !!h?.helper_id && Date.parse(h.claimed_at) > now - SIGNUP_CLAIM_MS;
  const addToDay = async (person) => {
    if (!activeDay) return;
    const ref = signupRef(person);
    const members = await memberRefsOfActiveDay();
    if (members.has(ref)) return;
    try {
      await sr.SignupDayPerson.create({
        company_id: companyId, signup_day_id: activeDay.id, person_ref: ref,
        person_name: person.name || '', email: emailOf(person.email), phone: person.phone || '',
        employee_id: person.employee_id || '',
      });
    } catch (error) {
      if (!(await dayPeople(activeDay.id)).some((row) => row.person_ref === ref)) throw error;
    }
    members.add(ref);
  };
  const peopleState = (staff, rows, tokens) => {
    const alerts = new Set(tokens.map((t) => emailOf(t.email)).filter(Boolean));
    return staff.map((p) => {
      const ref = signupRef(p);
      const h = rows.find((r) => r.person_ref === ref);
      const email = emailOf(p.email);
      const app = p.registered && email && alerts.has(email) ? 'alerts' : h?.has_app_at ? 'ticked' : '';
      return {
        key: p.key, ref, name: p.name, email: p.email || '', phone: p.phone || '', employee_id: p.employee_id || '',
        registered: !!p.registered, app,
        pickup: p.pickup_lat != null && p.pickup_lng != null, pickup_name: p.pickup_name || '',
        pickup_lat: p.pickup_lat ?? null, pickup_lng: p.pickup_lng ?? null,
        card: CARD[p.status] || '', card_tail: p.card?.card_uid ? String(p.card.card_uid).slice(-4) : '',
        bus: p.assigned_vehicle || '', vehicle_id: p.vehicle_id || '',
        helper: fresh(h) ? { name: h.helper_name || 'Someone', mine: h.helper_id === user.id, since: h.claimed_at } : null,
        invite_sent_at: h?.invite_sent_at || null, invite_sent_by: h?.invite_sent_by || '',
      };
    });
  };
  const snapshotRows = (day, people) => people.map((p) => ({
    company_id: companyId, signup_day_id: day.id, person_ref: p.ref, person_name: p.name || '',
    email: emailOf(p.email), phone: p.phone || '', employee_id: p.employee_id || '',
    registered: !!p.registered, app: p.app || '', pickup: !!p.pickup, pickup_name: p.pickup_name || '',
    pickup_lat: p.pickup_lat, pickup_lng: p.pickup_lng, card: p.card || '', card_tail: p.card_tail || '',
    bus: p.bus || '', vehicle_id: p.vehicle_id || '', helper_name: p.helper?.name || '',
    invite_sent_at: p.invite_sent_at || null, invite_sent_by: p.invite_sent_by || '',
  }));
  // Find the person on this hotel's list, or say they aren't on it.
  const personFor = async (ref) => {
    const want = text(ref, 200);
    if (!want) return null;
    const staff = await staffOf();
    if (activeDay && !(await dayPeople(activeDay.id)).some((row) => row.person_ref === want)) return null;
    return staff.find((p) => signupRef(p) === want) || null;
  };
  const save = async (existing, ref, person, data) => {
    const row = { company_id: companyId, signup_day_id: activeDay?.id || '', person_ref: ref, person_name: person.name, ...data };
    return existing ? sr.SignupHelp.update(existing.id, row) : sr.SignupHelp.create(row);
  };
  // Emails one person their setup link. Returns a status word for the page:
  // sent · off (switched off in Admin → Notifications) · failed · no_email ·
  // signed_in (already has an account) · just_sent.
  const invite = async (person, rows) => {
    const email = emailOf(person.email);
    if (!email) return 'no_email';
    if (person.registered) return 'signed_in';
    const ref = signupRef(person);
    const h = rows.find((r) => r.person_ref === ref);
    if (Date.parse(h?.invite_sent_at) > now - INVITE_GAP_MS) return 'just_sent';
    const link = await issueSignupInvite(sr, companyId, email, now);
    const result = await sendAccountEmail(base44, 'signup_invite', email, signupInviteEmail({ name: person.name, hotel: company.name, url: link.url, days: INVITE_DAYS }), { companyId });
    if (!result.sent) return result.failed ? 'failed' : 'off';
    await save(h, ref, person, { invite_sent_at: new Date(now).toISOString(), invite_sent_by: helperName });
    await audit(base44, user, { action: 'update', entity: 'SignupHelp', page: '/admin/signup-day', summary: `Sign-up day: emailed ${person.name} a setup link for ${company.name || 'the hotel'}` });
    return 'sent';
  };
  const noJoinCode = () => Response.json({ error: 'This hotel has no join code yet. Make one in Admin → Companies first.', code: 'no_join_code' }, { status: 409 });

  switch (body.action) {
    case 'signup_start_day': {
      const name = text(body.name, 120);
      if (!name) return Response.json({ error: 'Give this sign-up day a name' }, { status: 400 });
      const staff = await staffOf();
      const [rows, tokens] = await Promise.all([helps(), sr.PushToken.list('-updated_date', 5000)]);
      let previous = null;
      if (activeDay) {
        const members = await dayPeople(activeDay.id);
        const memberRefs = new Set(members.map((row) => row.person_ref));
        const people = peopleState(staff.filter((person) => memberRefs.has(signupRef(person))), rows, tokens);
        const counts = dayTotals(people);
        const endedAt = new Date(now).toISOString();
        const snapshots = snapshotRows(activeDay, people);
        const membersByRef = new Map(members.map((row) => [row.person_ref, row]));
        for (const snapshot of snapshots) {
          const member = membersByRef.get(snapshot.person_ref);
          if (member) await sr.SignupDayPerson.update(member.id, snapshot);
        }
        await sr.SignupDay.update(activeDay.id, { active: false, ended_at: endedAt, ...counts });
        previous = { ...activeDay, active: false, ended_at: endedAt, ...counts };
      } else if (!days.length && staff.length) {
        // The first named day starts from the old, all-company list. Keep that
        // list and its existing progress as a readable, clearly labelled history item.
        const legacyRows = (await sr.SignupHelp.filter({ company_id: companyId }, '-updated_date', 5000))
          .filter((row) => row.company_id === companyId && !row.signup_day_id);
        const people = peopleState(staff, legacyRows, tokens);
        const counts = dayTotals(people);
        previous = await sr.SignupDay.create({
          company_id: companyId, name: 'Previous sign-up list', active: false,
          ended_at: new Date(now).toISOString(), ...counts,
        });
        const snapshots = snapshotRows(previous, people);
        if (snapshots.length) await sr.SignupDayPerson.bulkCreate(snapshots);
        for (const row of legacyRows) await sr.SignupHelp.update(row.id, { signup_day_id: previous.id });
      }
      const day = await sr.SignupDay.create({
        company_id: companyId, name, active: true, started_at: new Date(now).toISOString(),
        ended_at: null, total: 0, signed_count: 0, app_count: 0, pickup_count: 0, card_count: 0, ready_count: 0,
      });
      await audit(base44, user, { action: 'create', entity: 'SignupDay', record_id: day.id, page: '/admin/signup-day',
        summary: `Started sign-up day ${name} for ${company.name || 'the hotel'}` });
      return Response.json({ ok: true, day, previous });
    }

    // End the running day: its list goes to history, and the hotel's sign-up
    // iPads are disconnected (they need a new QR for the next day).
    case 'signup_end_day': {
      if (!activeDay) return Response.json({ error: 'No sign-up day is running' }, { status: 409 });
      const staff = await staffOf();
      const [rows, tokens] = await Promise.all([helps(), sr.PushToken.list('-updated_date', 5000)]);
      const members = await dayPeople(activeDay.id);
      const memberRefs = new Set(members.map((row) => row.person_ref));
      const people = peopleState(staff.filter((person) => memberRefs.has(signupRef(person))), rows, tokens);
      const counts = dayTotals(people);
      const endedAt = new Date(now).toISOString();
      const membersByRef = new Map(members.map((row) => [row.person_ref, row]));
      for (const snapshot of snapshotRows(activeDay, people)) {
        const member = membersByRef.get(snapshot.person_ref);
        if (member) await sr.SignupDayPerson.update(member.id, snapshot);
      }
      // Anyone still waiting for approval on an iPad is refused with the day.
      for (const member of members.filter((row) => row.approval === 'waiting')) await sr.SignupDayPerson.update(member.id, { approval: 'refused', approval_by: helperName, approval_at: endedAt });
      await sr.SignupDay.update(activeDay.id, { active: false, ended_at: endedAt, ...counts });
      let ipads = 0;
      for (const device of (await sr.KioskDevice.filter({ company_id: companyId, kiosk_type: 'signup' }, '-created_date', 200)).filter((d) => d.company_id === companyId && d.kiosk_type === 'signup' && d.status === 'active')) {
        await sr.KioskDevice.update(device.id, { status: 'revoked', paired: false, signup_live: null });
        for (const c of await sr.DeviceCredential.filter({ device_id: device.id }, '-issued_at', 10)) await sr.DeviceCredential.delete(c.id);
        if (device.paired) ipads++;
      }
      await audit(base44, user, { action: 'update', entity: 'SignupDay', record_id: activeDay.id, page: '/admin/signup-day',
        summary: `Ended sign-up day ${activeDay.name || ''} for ${company.name || 'the hotel'}${ipads ? `, disconnected ${ipads} iPad${ipads === 1 ? '' : 's'}` : ''}` });
      return Response.json({ ok: true, day: { ...activeDay, active: false, ended_at: endedAt, ...counts }, ipads });
    }

    case 'signup_history': {
      const dayId = text(body.day_id, 80);
      if (!dayId) return Response.json({ error: 'Choose a previous sign-up day' }, { status: 400 });
      const day = (await sr.SignupDay.get(dayId).catch(() => null));
      if (!day || day.company_id !== companyId) return Response.json({ error: 'Sign-up day not found' }, { status: 404 });
      if (day.active) return Response.json({ error: 'That sign-up day is still active' }, { status: 409 });
      const people = (await dayPeople(day.id)).map((p) => ({
        ref: p.person_ref, name: p.person_name || '', email: p.email || '', phone: p.phone || '',
        employee_id: p.employee_id || '', registered: !!p.registered, app: p.app || '',
        pickup: !!p.pickup, pickup_name: p.pickup_name || '', pickup_lat: p.pickup_lat ?? null,
        pickup_lng: p.pickup_lng ?? null, card: p.card || '', card_tail: p.card_tail || '',
        bus: p.bus || '', vehicle_id: p.vehicle_id || '',
        helper: p.helper_name ? { name: p.helper_name, mine: false } : null,
        invite_sent_at: p.invite_sent_at || null, invite_sent_by: p.invite_sent_by || '',
      }));
      return Response.json({ day, people });
    }

    case 'signup_remove': {
      const person = await personFor(body.person_ref);
      if (!person) return Response.json({ error: 'Passenger not found in this company' }, { status: 404 });
      // Out completely, app login and sign-in included (removePassenger only
      // ever deletes passenger logins). A hotel's own manager can't reach into
      // another hotel, so someone who also rides with another company is only
      // taken off this one.
      const email = emailOf(person.email);
      const accounts = email ? (await sr.User.list()).filter((u) => emailOf(u.email) === email && ['staff', 'passenger'].includes(u.role)) : [];
      const ids = new Set([...accounts.map((u) => u.id), ...(person.source === 'user' ? [person.id] : [])]);
      const elsewhere =
        (await sr.CompanyMembership.list('-updated_date', 5000)).some((m) => ids.has(m.user_id) && m.active && m.company_id && m.company_id !== companyId) ||
        (!!email && (await sr.Contact.list('-updated_date', 5000)).some((c) => emailOf(c.email) === email && c.company_id && c.company_id !== companyId));
      let companies = [companyId], loginDeleted = false;
      if (user.role === 'admin' || !elsewhere) {
        const done = await removePassenger(sr, person, base44.asServiceRole.deleteSignIn?.bind(base44.asServiceRole));
        companies = [...new Set([companyId, ...done.companies])];
        loginDeleted = done.logins > 0;
      } else await changePassengerCompany(sr, person, null, true);
      await audit(base44, user, { action: 'delete', entity: person.source === 'user' ? 'User' : 'Contact', record_id: person.id,
        summary: `Removed ${person.name} from ${company.name}'s sign-up list${loginDeleted ? ', app login deleted' : elsewhere ? ' (still rides with another company)' : ''}` });
      for (const id of companies) {
        for (const tablet of await sr.KioskDevice.filter({ company_id: id, kiosk_type: 'bus_boarding' }))
          if (tablet.company_id === id) await sr.KioskDevice.update(tablet.id, { directory_sent_at: new Date(now).toISOString() });
      }
      return Response.json({ ok: true, login_deleted: loginDeleted, kept_for_other_company: !loginDeleted && !!elsewhere && user.role !== 'admin' });
    }
    case 'signup_edit': {
      const oldRef = text(body.person_ref, 200);
      const person = await personFor(oldRef);
      if (!person) return Response.json({ error: "That person isn't on this hotel's list" }, { status: 404 });
      const name = text(body.name, 120);
      if (!name) return Response.json({ error: 'Type their name' }, { status: 400 });
      const typedEmail = text(body.email, 160);
      const email = emailOf(typedEmail);
      if (typedEmail && !email) return Response.json({ error: 'That email address looks wrong' }, { status: 400 });
      const phone = text(body.phone, 40);
      const oldEmail = emailOf(person.email);
      if (person.registered && email !== oldEmail) {
        return Response.json({ error: 'Change their sign-in email through their account instead' }, { status: 409 });
      }
      if (email && email !== oldEmail && (await staffOf()).some((p) => emailOf(p.email) === email)) {
        return Response.json({ error: 'That email is already used by someone on this company list' }, { status: 409 });
      }

      const changed = [];
      if (name !== person.name) changed.push('name');
      if (email !== oldEmail) changed.push('email');
      if (phone !== String(person.phone || '').trim()) changed.push('phone number');
      const newPerson = { ...person, name, email, phone };
      const newRef = signupRef(newPerson);
      if (email !== oldEmail && oldEmail) {
        const grants = await sr.VerificationGrant.filter({ purpose: INVITE_PURPOSE, subject: inviteSubject(oldEmail) }, '-created_date', 50);
        for (const grant of grants) {
          if (grant.company_id === companyId && Date.parse(grant.expires_at) > now) {
            await sr.VerificationGrant.update(grant.id, { expires_at: new Date(now).toISOString() });
          }
        }
      }

      if (person.source === 'user') {
        await sr.User.update(person.id, { display_name: name, phone });
        if (oldEmail && person.company_id) {
          const contacts = await sr.Contact.filter({ company_id: person.company_id }, '-updated_date', 2000);
          for (const contact of contacts) {
            if (contact.company_id === person.company_id && ['staff', 'passenger'].includes(contact.type || 'passenger') &&
                emailOf(contact.email) === oldEmail) {
              await sr.Contact.update(contact.id, { name, phone });
            }
          }
        }
      } else {
        await sr.Contact.update(person.id, { name, email, phone });
        if (person.registered && oldEmail) {
          const [users, staffIds] = await Promise.all([
            sr.User.list(),
            linkedStaffIds ? linkedStaffIds(base44, companyId) : Promise.resolve(new Set()),
          ]);
          for (const account of users) {
            if (emailOf(account.email) === oldEmail && ['staff', 'passenger'].includes(account.role) &&
                (account.company_id === companyId || staffIds.has(account.id))) {
              await sr.User.update(account.id, { display_name: name, phone });
            }
          }
        }
      }

      const help = (await helps()).find((row) => row.person_ref === oldRef);
      if (help) {
        const patch = { person_name: name };
        if (newRef !== oldRef) Object.assign(patch, { person_ref: newRef, invite_sent_at: null, invite_sent_by: '' });
        await sr.SignupHelp.update(help.id, patch);
      }
      if (activeDay) {
        const member = (await dayPeople(activeDay.id)).find((row) => row.person_ref === oldRef);
        if (member) await sr.SignupDayPerson.update(member.id, {
          person_ref: newRef, person_name: name, email, phone, employee_id: person.employee_id || '',
        });
      }
      if (changed.length) {
        await audit(base44, user, { action: 'update', entity: person.source === 'user' ? 'User' : 'Contact',
          record_id: person.id, page: '/admin/signup-day',
          summary: `Sign-up day: corrected ${changed.join(', ')} for ${name} at ${company.name || 'the hotel'}` });
      }
      return Response.json({ ok: true, person_ref: newRef });
    }
    case 'signup_state': {
      const [directory, rows, tokens, vehicles, routes] = await Promise.all([staffOf(), helps(), sr.PushToken.list('-updated_date', 5000), sr.Vehicle.filter({ company_id: companyId }, 'name', 500), sr.Route.filter({ company_id: companyId }, '-created_date', 200)]);
      const members = activeDay ? await dayPeople(activeDay.id) : [];
      const memberRefs = new Set(members.map((row) => row.person_ref));
      const staff = activeDay ? directory.filter((person) => memberRefs.has(signupRef(person))) : directory;
      const routeOf = new Map(routes.filter((r) => r.company_id === companyId).map((r) => [r.id, r]));
      const people = peopleState(staff, rows, tokens);
      return Response.json({
        company: { id: company.id, name: company.name || '', join_code: company.access_code || '' },
        // The hotel's buses, so a helper can put someone on one with their pickup.
        // With the road its route drives, to suggest the bus that passes a pickup spot.
        buses: vehicles.filter((v) => v.company_id === companyId).map((v) => {
          const r = routeOf.get(v.route_id);
          return { id: v.id, name: v.name || 'Bus', route: r ? { id: r.id, name: r.name || 'Route', path: Array.isArray(r.path) ? r.path : [] } : null };
        }),
        day: activeDay,
        history: days.filter((d) => !d.active).sort((a, b) => Date.parse(b.ended_at || b.started_at) - Date.parse(a.ended_at || a.started_at)),
        people, me: helperName, claim_minutes: SIGNUP_CLAIM_MS / 60_000, at: new Date(now).toISOString(),
      });
    }

    // "I'm helping": take a person, or let go of them (release). Someone
    // else's current claim needs take_over, which the page asks about first.
    case 'signup_claim': {
      const ref = text(body.person_ref, 200);
      const person = await personFor(ref);
      if (!person) return Response.json({ error: "That person isn't on this hotel's list" }, { status: 404 });
      const h = (await helps()).find((r) => r.person_ref === ref);
      if (body.release) {
        if (h?.helper_id && (h.helper_id === user.id || !fresh(h) || body.take_over)) await sr.SignupHelp.update(h.id, { helper_id: '', helper_name: '', claimed_at: null });
        return Response.json({ ok: true });
      }
      if (fresh(h) && h.helper_id !== user.id && !body.take_over) {
        return Response.json({ ok: false, code: 'taken', helper_name: h.helper_name, error: `${h.helper_name || 'Someone'} is already helping ${person.name}.` }, { status: 409 });
      }
      await save(h, ref, person, { helper_id: user.id, helper_name: helperName, claimed_at: new Date(now).toISOString() });
      return Response.json({ ok: true });
    }

    // The helper saw the app on the person's phone (or takes the tick back).
    case 'signup_app': {
      const ref = text(body.person_ref, 200);
      const person = await personFor(ref);
      if (!person) return Response.json({ error: "That person isn't on this hotel's list" }, { status: 404 });
      const h = (await helps()).find((r) => r.person_ref === ref);
      const has = body.has_app === true;
      await save(h, ref, person, { has_app_at: has ? new Date(now).toISOString() : null, has_app_by: has ? helperName : '' });
      return Response.json({ ok: true });
    }

    // Add someone who isn't on the list yet, on the spot.
    case 'signup_add': {
      const name = text(body.name, 120);
      if (!name) return Response.json({ error: 'Type their name' }, { status: 400 });
      const typed = text(body.email, 160);
      const email = emailOf(typed);
      if (typed && !email) return Response.json({ error: 'That email address looks wrong' }, { status: 400 });
      const wantsInvite = body.send_invite === true && !!email;
      if (wantsInvite && !company.access_code) return noJoinCode();
      const staff = await staffOf();
      const same = staff.find((p) => email ? emailOf(p.email) === email : !emailOf(p.email) && p.name.trim().toLowerCase() === name.toLowerCase());
      if (same) {
        await addToDay(same);
        const status = wantsInvite ? await invite(same, await helps()) : undefined;
        return Response.json({ ok: true, existing: true, person_ref: signupRef(same), name: same.name, invite: status });
      }
      const contact = await sr.Contact.create({
        name, email, phone: text(body.phone, 40), employee_id: text(body.employee_id, 40),
        type: 'staff', company_id: companyId, company_name: company.name || '',
      });
      await audit(base44, user, { action: 'create', entity: 'Contact', record_id: contact.id, page: '/admin/signup-day', summary: `Sign-up day: added ${name} to ${company.name || 'the hotel'}` });
      const ref = email ? 'email:' + email : `contact:${contact.id}`;
      await addToDay({ key: `contact:${contact.id}`, name, email, phone: text(body.phone, 40), employee_id: text(body.employee_id, 40) });
      let status;
      if (wantsInvite) {
        const person = await personFor(ref);
        status = person ? await invite(person, await helps()) : 'failed';
      }
      return Response.json({ ok: true, person_ref: ref, name, invite: status });
    }

    // The hotel's staff list from a spreadsheet: adds the people not on it
    // yet and says which rows were skipped and why.
    case 'signup_import': {
      const rows = Array.isArray(body.rows) ? body.rows : [];
      if (!rows.length) return Response.json({ error: 'The list is empty' }, { status: 400 });
      if (rows.length > MAX_IMPORT) return Response.json({ error: `Add at most ${MAX_IMPORT} people at a time` }, { status: 400 });
      const staff = await staffOf();
      const emails = new Set(staff.map((p) => emailOf(p.email)).filter(Boolean));
      const names = new Set(staff.filter((p) => !emailOf(p.email)).map((p) => p.name.trim().toLowerCase()));
      const add = [], skipped = [];
      for (const [i, row] of rows.entries()) {
        const name = text(row?.name, 120), typed = text(row?.email, 160), email = emailOf(typed);
        if (!name) { skipped.push({ row: i + 1, reason: 'No name' }); continue; }
        if (typed && !email) { skipped.push({ row: i + 1, name, reason: 'Email looks wrong' }); continue; }
        const existing = staff.find((person) => email ? emailOf(person.email) === email
          : !emailOf(person.email) && person.name.trim().toLowerCase() === name.toLowerCase());
        if (email ? emails.has(email) : names.has(name.toLowerCase())) {
          if (existing) await addToDay(existing);
          skipped.push({ row: i + 1, name, reason: 'Already on the list' });
          continue;
        }
        if (email) emails.add(email); else names.add(name.toLowerCase());
        add.push({ name, email, phone: text(row?.phone, 40), employee_id: text(row?.employee_id, 40), type: 'staff', company_id: companyId, company_name: company.name || '' });
      }
      const created = add.length ? await sr.Contact.bulkCreate(add) : [];
      for (const contact of created || []) {
        await addToDay({
          key: `contact:${contact.id}`, name: contact.name, email: contact.email,
          phone: contact.phone, employee_id: contact.employee_id,
        });
      }
      if (add.length) await audit(base44, user, { action: 'create', entity: 'Contact', page: '/admin/signup-day', summary: `Sign-up day: added ${add.length} staff to ${company.name || 'the hotel'} from a list` });
      // The people with an email address, for the page to send setup emails to in turns.
      return Response.json({ ok: true, added: add.length, skipped, invite_refs: add.filter((p) => p.email).map((p) => 'email:' + p.email) });
    }

    // Email setup links to up to INVITES_PER_CALL people on the list.
    case 'signup_invite': {
      const refs = [...new Set((Array.isArray(body.person_refs) ? body.person_refs : [body.person_ref]).map((r) => text(r, 200)).filter(Boolean))];
      if (!refs.length) return Response.json({ error: 'Choose who to email' }, { status: 400 });
      if (refs.length > INVITES_PER_CALL) return Response.json({ error: `Send at most ${INVITES_PER_CALL} at a time` }, { status: 400 });
      if (!company.access_code) return noJoinCode();
      const [directory, rows] = await Promise.all([staffOf(), helps()]);
      const members = activeDay ? await dayPeople(activeDay.id) : [];
      const memberRefs = new Set(members.map((row) => row.person_ref));
      const staff = activeDay ? directory.filter((person) => memberRefs.has(signupRef(person))) : directory;
      const results = [];
      for (const ref of refs) {
        const person = staff.find((p) => signupRef(p) === ref);
        results.push({ ref, name: person?.name || '', status: person ? await invite(person, rows) : 'not_on_list' });
      }
      return Response.json({ ok: true, sent: results.filter((r) => r.status === 'sent').length, results });
    }
  }
  return Response.json({ error: 'Unknown action' }, { status: 400 });
}
