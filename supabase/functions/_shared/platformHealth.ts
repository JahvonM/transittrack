// Pure helpers for the Platform page's Users and Services tabs: no personal details leave here, only counts and
// the plain words from each provider's public status page.

export const SERVICES = [
  { key: 'supabase', name: 'Supabase (database)', url: 'https://status.supabase.com/api/v2/status.json', page: 'https://status.supabase.com' },
  { key: 'cloudflare', name: 'Cloudflare (website)', url: 'https://www.cloudflarestatus.com/api/v2/status.json', page: 'https://www.cloudflarestatus.com' },
  { key: 'digitalocean', name: 'DigitalOcean (servers)', url: 'https://status.digitalocean.com/api/v2/status.json', page: 'https://status.digitalocean.com' },
  { key: 'github', name: 'GitHub (code and builds)', url: 'https://www.githubstatus.com/api/v2/status.json', page: 'https://www.githubstatus.com' },
] as const;

/** Atlassian Statuspage answers { status: { indicator: none|minor|major|critical, description } }. */
export function parseStatus(json: any): { level: 'ok' | 'watch' | 'problem' | 'unknown'; text: string } {
  const indicator = json?.status?.indicator;
  const text = typeof json?.status?.description === 'string' ? json.status.description.replace(/[\u0000-\u001f]+/g, ' ').slice(0, 120) : '';
  if (indicator === 'none') return { level: 'ok', text: text || 'All systems operational' };
  if (indicator === 'minor' || indicator === 'maintenance') return { level: 'watch', text: text || 'Minor issue' };
  if (indicator === 'major' || indicator === 'critical') return { level: 'problem', text: text || 'Major outage' };
  return { level: 'unknown', text: 'Status not available' };
}

/** A site check: up and quick is ok, up and slow is watch, down is a problem. */
export function siteLevel(ok: boolean, ms: number): 'ok' | 'watch' | 'problem' {
  return !ok ? 'problem' : ms > 3000 ? 'watch' : 'ok';
}

export function summariseUsers(users: any[], now: number) {
  const day = 86_400_000;
  const by_role: Record<string, number> = {};
  let new_7d = 0, new_30d = 0, disabled = 0, main_admins = 0;
  for (const u of users) {
    const role = typeof u?.role === 'string' && u.role ? u.role : 'none';
    by_role[role] = (by_role[role] || 0) + 1;
    const made = Date.parse(u?.created_date);
    if (Number.isFinite(made)) { if (now - made <= 7 * day) new_7d++; if (now - made <= 30 * day) new_30d++; }
    if (u?.disabled === true) disabled++;
    if (u?.role === 'admin' && u?.platform_owner === true && u?.disabled !== true) main_admins++;
  }
  return { total: users.length, by_role, new_7d, new_30d, disabled, main_admins };
}
