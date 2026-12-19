import { createClientFromRequest } from '../_shared/base44-compat.ts';
import { secrets } from '../_shared/base44-compat.ts';
import { reserveAttempt } from '../_shared/atomicOps.ts';
import { tabletSummary, errorSummary, healthLevel } from '../_shared/platformOverview.ts';
// A read-only health summary for the owner's scheduled checks (Claude Code scheduled tasks), which have no
// login. It is reached with one long secret, TT_PLATFORM_STATUS_TOKEN, set by the owner as a server secret.
// It returns counts and the names of quiet tablets only: no people, no messages, no stack traces, and it
// can change nothing. Without the secret set, or with the wrong one, it answers 401 and nothing else.
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
async function digest(value: string) { return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))); }
async function sameSecret(given: string, expected: string) {
  const [a, b] = await Promise.all([digest(given), digest(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
export default async function (req: Request) {
  try {
    if (req.method !== 'POST') return reply({ error: 'POST required' }, 405);
    const expected = String(secrets.get('TT_PLATFORM_STATUS_TOKEN') || '');
    const given = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    const client = createClientFromRequest(req);
    const db = client.asServiceRole.entities;
    if (expected.length < 32 || !given || !(await sameSecret(given, expected))) {
      // Wrong guesses are counted; past the budget they are told to stop rather than told 'wrong'.
      const room = await reserveAttempt(client, 'platform-status-bad', 60, 600_000).catch(() => false);
      return reply({ error: room ? 'Not authorized' : 'Too many attempts' }, room ? 401 : 429);
    }
    const [devices, errors] = await Promise.all([
      db.KioskDevice.list('-created_date', 500),
      db.ClientError.list('-created_date', 1000).catch(() => []),
    ]);
    const tablets = tabletSummary(devices);
    const errs = errorSummary(errors);
    const now = Date.now();
    return reply({
      generated_at: new Date(now).toISOString(),
      level: healthLevel(tablets, errs),
      tablets: {
        total: tablets.total, online: tablets.online, quiet: tablets.stale + tablets.silent, unpaired: tablets.unpaired,
        update_available: tablets.updateAvailable, versions: tablets.versions,
        quiet_list: tablets.offline.slice(0, 20).map((t: any) => ({ name: String(t.name).slice(0, 60), minutes_quiet: t.at ? Math.round((now - t.at) / 60000) : null })),
      },
      errors: { open: errs.open, last_hour: errs.lastHour, last_day: errs.lastDay, by_area: errs.byArea, top: errs.top.map((e: any) => ({ message: String(e.message).slice(0, 140), count: e.count })) },
    });
  } catch {
    return reply({ error: 'Status unavailable' }, 500);
  }
}
