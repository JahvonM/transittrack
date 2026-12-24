import { createClientFromRequest } from '../_shared/base44-compat.ts';
import { mainAdminsOnly } from '../_shared/mainAdmin.ts';
import { SERVICES, parseStatus, siteLevel, summariseUsers } from '../_shared/platformHealth.ts';
// Read-only health for the Platform page (main admins only): counts of people by role, and whether the
// services the app depends on are up. Only fixed addresses are fetched; the browser can't choose one.
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const SITE = 'https://app.mcsweenstransport.com/';
async function timed(url: string, init: RequestInit = {}) {
  const t = Date.now();
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(6000) });
    return { ok: r.ok, ms: Date.now() - t, res: r };
  } catch { return { ok: false, ms: Date.now() - t, res: null as Response | null }; }
}
export default async function (req: Request) {
  try {
    if (req.method !== 'POST') return reply({ error: 'POST required' }, 405);
    const client = createClientFromRequest(req);
    const admin = await client.auth.me().catch(() => null);
    const refused = mainAdminsOnly(admin);
    if (refused) return refused;
    const db = client.asServiceRole.entities;

    const dbStart = Date.now();
    const [users, site, ...statuses] = await Promise.all([
      db.User.list('-created_date', 5000).catch(() => null),
      timed(SITE, { method: 'HEAD' }),
      ...SERVICES.map(async (s) => {
        const r = await timed(s.url, { headers: { Accept: 'application/json' } });
        const json = r.ok && r.res ? await r.res.json().catch(() => null) : null;
        return { key: s.key, name: s.name, page: s.page, ms: r.ms, ...parseStatus(json) };
      }),
    ]);
    const dbMs = Date.now() - dbStart;
    return reply({
      generated_at: new Date().toISOString(),
      users: users ? summariseUsers(users, Date.now()) : null,
      own: [
        { key: 'database', name: 'Your database', level: users ? (dbMs > 3000 ? 'watch' : 'ok') : 'problem', text: users ? `Answered in ${dbMs} ms` : 'Did not answer', ms: dbMs },
        { key: 'site', name: 'Your website', level: siteLevel(site.ok, site.ms), text: site.ok ? `Answered in ${site.ms} ms` : 'Did not answer', ms: site.ms },
      ],
      services: statuses,
    });
  } catch {
    return reply({ error: 'Something went wrong. Please try again.' }, 500);
  }
}
