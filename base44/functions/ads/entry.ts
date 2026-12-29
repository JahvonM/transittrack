import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { isMainAdmin, MAIN_ADMINS_ONLY } from '../../shared/mainAdmin.ts';
import { claimOnce } from '../../shared/atomicOps.ts';
import { AD_PLACES, adPlaces, adSeconds, adState, adToday, cleanAd, countAd, publicAd, servingAds } from '../../shared/ads.ts';

// Advertisements (docs/ads.md).
//
// Anyone signed in:
//   feed { place: 'passenger' }      the ads to show them now, in turn order
//   seen { ad_ids, place }           they were shown (counted at most once
//                                    per person and ad every 10 minutes)
//   tap { ad_id, place }             they opened its link (once a minute)
// Main admins (Admin → Advertisements):
//   list                             every ad, where it stands today, and its
//                                    counts by place (all time and 7 days)
//   save { id?, ...fields }          add or change one (shared/ads.ts cleanAd)
//   delete { id }
//   move { id, direction: -1 | 1 }   earlier or later in the turn order
//
// Bus tablets get their ads from kioskHeartbeat, office TVs from officeDisplay.

const json = (body: unknown, status = 200) => Response.json(body, { status });
const fail = (status: number, message: string) => { throw Object.assign(new Error(message), { status }); };
const ID = /^[A-Za-z0-9_-]{1,64}$/;

async function companiesOf(db: any, user: any): Promise<string[]> {
  if (['admin', 'mechanic'].includes(user.role)) return [];
  const rows = await db.CompanyMembership.filter({ user_id: user.id, active: true }, '-updated_date', 50).catch(() => []);
  return [...new Set([user.company_id, ...rows.map((r: any) => r.company_id)].filter((id) => typeof id === 'string' && id))];
}

function adminView(ad: any, counts: any[], today: string) {
  const byPlace: Record<string, { views: number; taps: number; views_7d: number; taps_7d: number }> = {};
  for (const c of counts) {
    if (c.ad_id !== ad.id) continue;
    byPlace[c.place] = { views: Number(c.views) || 0, taps: Number(c.taps) || 0, views_7d: Number(c.views_7d) || 0, taps_7d: Number(c.taps_7d) || 0 };
  }
  const total = Object.values(byPlace).reduce((t, c) => ({ views: t.views + c.views, taps: t.taps + c.taps, views_7d: t.views_7d + c.views_7d, taps_7d: t.taps_7d + c.taps_7d }), { views: 0, taps: 0, views_7d: 0, taps_7d: 0 });
  return {
    id: ad.id, title: ad.title || '', message: ad.message || '', link: ad.link || '', image_url: ad.image_url || '', video_url: ad.video_url || '',
    starts_on: ad.starts_on || '', ends_on: ad.ends_on || '', placements: adPlaces(ad), seconds: adSeconds(ad),
    active: ad.active !== false, order: Number(ad.order) || 0, company_id: ad.company_id || '', created_date: ad.created_date || '',
    state: adState(ad, today), counts: { ...total, by_place: byPlace },
  };
}

export default async function (req: Request) {
  try {
    if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
    const base44 = createClientFromRequest(req), sr = base44.asServiceRole, db = sr.entities;
    const session = await base44.auth.me().catch(() => null);
    if (!session) return json({ error: 'Sign in required' }, 401);
    const user = await db.User.get(session.id).catch(() => null);
    if (!user || user.id !== session.id || user.disabled === true) return json({ error: 'Sign in required' }, 401);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '');
    const today = adToday();
    const all = async () => (await db.Advertisement.list('order', 500)).filter((a: any) => a?.id)
      .sort((a: any, b: any) => (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.created_date || '').localeCompare(String(b.created_date || '')));

    if (action === 'feed' || action === 'seen' || action === 'tap') {
      // Only the passenger app asks here; tablets and TVs report through their own functions.
      if (body?.place !== 'passenger') fail(400, 'Choose where the ads show');
      const serving = servingAds(await all(), { place: 'passenger', companyIds: await companiesOf(db, user), today });
      if (action === 'feed') return json({ ads: serving.map((a) => publicAd(a, 'passenger')) });
      const live = new Set(serving.map((a) => a.id));
      if (action === 'seen') {
        const ids = [...new Set((Array.isArray(body.ad_ids) ? body.ad_ids : []).filter((id: unknown) => typeof id === 'string' && live.has(id)))].slice(0, 20) as string[];
        let counted = 0;
        for (const id of ids) if (claimOnce(`ad-seen:${user.id}:${id}`, 10 * 60_000) && await countAd(sr, id, 'passenger', 1, 0)) counted++;
        return json({ ok: true, counted });
      }
      const id = typeof body.ad_id === 'string' ? body.ad_id : '';
      if (!live.has(id)) return json({ ok: true, counted: 0 });
      const counted = claimOnce(`ad-tap:${user.id}:${id}`, 60_000) && await countAd(sr, id, 'passenger', 0, 1);
      return json({ ok: true, counted: counted ? 1 : 0 });
    }

    if (!isMainAdmin(user)) return json({ error: MAIN_ADMINS_ONLY }, 403);
    const audit = (summary: string, recordId = '') => db.AuditLog.create({
      action: 'update', entity: 'Advertisement', record_id: recordId, page: '/admin/ads',
      actor_email: user.email || '', actor_name: user.display_name || user.full_name || '', actor_role: user.role, summary,
    }).catch(() => {});
    const load = async (id: unknown) => {
      if (typeof id !== 'string' || !ID.test(id)) fail(400, 'Choose an ad');
      const row = await db.Advertisement.get(id).catch(() => null);
      if (!row) fail(404, 'That ad is gone');
      return row;
    };
    const countsFor = async (ids: string[]) => {
      if (!ids.length || typeof sr.adCounts !== 'function') return { rows: [], ok: true };
      try { return { rows: await sr.adCounts(ids), ok: true }; } catch { return { rows: [], ok: false }; }
    };

    if (action === 'list') {
      const ads = await all();
      const counts = await countsFor(ads.map((a: any) => a.id));
      const companies = (await db.Company.list('name', 500).catch(() => [])).map((c: any) => ({ id: c.id, name: c.name || '' }));
      return json({ today, places: AD_PLACES, ads: ads.map((a: any) => adminView(a, counts.rows, today)), counts_ok: counts.ok, companies });
    }

    if (action === 'save') {
      const fields = body?.ad && typeof body.ad === 'object' ? body.ad : {};
      if (body?.id) {
        const row = await load(body.id);
        const patch = cleanAd(fields, { partial: true, existing: row });
        if (patch.company_id && !(await db.Company.get(patch.company_id).catch(() => null))) fail(400, 'That company is gone');
        const saved = await db.Advertisement.update(row.id, patch);
        await audit(`Changed ad: ${saved.title || row.title}`, row.id);
        return json({ ad: adminView(saved, [], today) });
      }
      const ad = cleanAd({ placements: ['passenger', 'tablet'], seconds: 10, active: true, ...fields });
      if (ad.company_id && !(await db.Company.get(ad.company_id).catch(() => null))) fail(400, 'That company is gone');
      const last = (await all()).reduce((m: number, a: any) => Math.max(m, Number(a.order) || 0), 0);
      const created = await db.Advertisement.create({ ...ad, order: typeof ad.order === 'number' ? ad.order : last + 1 });
      await audit(`Added ad: ${created.title}`, created.id);
      return json({ ad: adminView(created, [], today) });
    }

    if (action === 'delete') {
      const row = await load(body?.id);
      await db.Advertisement.delete(row.id);
      await audit(`Deleted ad: ${row.title || ''}`, row.id);
      return json({ ok: true });
    }

    if (action === 'move') {
      const row = await load(body?.id);
      const dir = Number(body?.direction) < 0 ? -1 : 1;
      const list = await all();
      const at = list.findIndex((a: any) => a.id === row.id);
      const other = list[at + dir];
      if (at < 0 || !other) return json({ ok: true, moved: false });
      // Numbered again in steps of one, so equal orders can't stick together.
      const order = list.map((a: any) => a.id);
      [order[at], order[at + dir]] = [order[at + dir], order[at]];
      for (let i = 0; i < order.length; i++) {
        const ad = list.find((a: any) => a.id === order[i]);
        if ((Number(ad.order) || 0) !== i + 1) await db.Advertisement.update(ad.id, { order: i + 1 });
      }
      return json({ ok: true, moved: true });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (error) {
    const status = Number((error as any)?.status ?? (error as any)?.response?.status) || 500;
    return json({ error: status < 500 ? (error as Error).message : 'Could not complete that. Try again.' }, status >= 400 && status <= 599 ? status : 500);
  }
}
