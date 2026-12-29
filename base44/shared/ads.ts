// Advertisements (docs/ads.md): McSween Transport's ads, run by main admins in
// Admin → Advertisements. Each ad shows in the places it is set for, between
// its first and last day, and takes turns with the other ads there.
//
// The ads function, kioskHeartbeat (bus tablets) and officeDisplay (office
// TVs) all choose what to show with servingAds, so the rule is the same
// everywhere.

export const AD_PLACES = ['passenger', 'tablet', 'office_tv'] as const;
export type AdPlace = typeof AD_PLACES[number];
// An ad saved before places existed shows where ads always did.
export const DEFAULT_PLACES: AdPlace[] = ['passenger', 'tablet'];
export const AD_SECONDS = { min: 5, max: 60, default: 10 };
export const AD_LIMITS = { title: 80, message: 240 };

const AD_DAY = /^\d{4}-\d{2}-\d{2}$/;
const AD_VIDEO = /\.(mp4|webm|m4v|mov)(\?|#|$)/i;

const adFail = (message: string) => { throw Object.assign(new Error(message), { status: 400 }); };

// Today in Grenada, as YYYY-MM-DD: ads start and end on whole local days.
export function adToday(now = Date.now()): string {
  return new Date(now).toLocaleDateString('en-CA', { timeZone: 'America/Grenada' });
}

function adRealDay(value: string) {
  if (!AD_DAY.test(value)) return false;
  const d = new Date(value + 'T12:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function adPlaces(ad: any): AdPlace[] {
  const list = Array.isArray(ad?.placements) ? ad.placements.filter((p: any) => (AD_PLACES as readonly string[]).includes(p)) : [];
  return list.length ? [...new Set(list)] as AdPlace[] : [...DEFAULT_PLACES];
}

export function adSeconds(ad: any): number {
  const n = Math.round(Number(ad?.seconds));
  return Number.isFinite(n) && n >= AD_SECONDS.min && n <= AD_SECONDS.max ? n : AD_SECONDS.default;
}

// Where an ad stands today: live, waiting for its first day, past its last
// day, or hidden by an admin.
export function adState(ad: any, today = adToday()): 'live' | 'scheduled' | 'ended' | 'hidden' {
  if (ad?.active === false) return 'hidden';
  if (ad?.starts_on && today < ad.starts_on) return 'scheduled';
  if (ad?.ends_on && today > ad.ends_on) return 'ended';
  return 'live';
}

const adHttpsUrl = (value: unknown, label: string) => {
  const text = String(value ?? '').trim();
  if (!text) return '';
  if (text.length > 2000) adFail(`${label} is too long`);
  let url: URL;
  try { url = new URL(text); } catch { return adFail(`${label} must start with https://`); }
  if (url.protocol !== 'https:') adFail(`${label} must start with https://`);
  return url.toString();
};

// An ad from Admin → Advertisements, checked. `partial` for a change to some
// fields only; the result holds only what was sent.
export function cleanAd(input: any, { partial = false, existing = null as any } = {}) {
  const out: Record<string, unknown> = {};
  const has = (k: string) => input && Object.prototype.hasOwnProperty.call(input, k);
  if (!partial || has('title')) {
    const title = String(input?.title ?? '').trim();
    if (!title) adFail('Give the ad a title');
    if (title.length > AD_LIMITS.title) adFail(`Keep the title to ${AD_LIMITS.title} characters`);
    out.title = title;
  }
  if (has('message')) {
    const message = String(input.message ?? '').trim();
    if (message.length > AD_LIMITS.message) adFail(`Keep the message to ${AD_LIMITS.message} characters`);
    out.message = message;
  }
  if (has('link')) out.link = adHttpsUrl(input.link, 'The link');
  if (has('image_url')) out.image_url = adHttpsUrl(input.image_url, 'The picture');
  if (has('video_url')) {
    const raw = String(input.video_url ?? '').trim();
    if (/^storage:\/\/private\/uploads\/[A-Za-z0-9._\/-]{1,300}$/.test(raw) && !raw.includes("..") && AD_VIDEO.test(raw)) out.video_url = raw;
    else {
      const video = adHttpsUrl(raw, 'The video');
      if (video && !AD_VIDEO.test(new URL(video).pathname)) adFail('Use an MP4 or WebM video');
      out.video_url = video;
    }
  }
  for (const k of ['starts_on', 'ends_on']) {
    if (!has(k)) continue;
    const day = String(input[k] ?? '').trim();
    if (day && !adRealDay(day)) adFail('Use a real date for the first and last day');
    out[k] = day;
  }
  const starts = (out.starts_on ?? existing?.starts_on ?? '') as string;
  const ends = (out.ends_on ?? existing?.ends_on ?? '') as string;
  if (starts && ends && ends < starts) adFail('The last day is before the first day');
  if (has('placements')) {
    const list = Array.isArray(input.placements) ? input.placements : [];
    if (list.some((p: any) => !(AD_PLACES as readonly string[]).includes(p))) adFail('Choose the passenger app, bus tablets or office TVs');
    if (!list.length) adFail('Choose at least one place to show it');
    out.placements = AD_PLACES.filter((p) => list.includes(p));
  }
  if (has('seconds')) {
    const n = Math.round(Number(input.seconds));
    if (!Number.isFinite(n) || n < AD_SECONDS.min || n > AD_SECONDS.max) adFail(`Show each ad for ${AD_SECONDS.min} to ${AD_SECONDS.max} seconds`);
    out.seconds = n;
  }
  if (has('active')) out.active = input.active !== false;
  if (has('order')) {
    const n = Number(input.order);
    if (!Number.isFinite(n) || Math.abs(n) > 1e6) adFail('That order is not a number');
    out.order = n;
  }
  if (has('company_id')) out.company_id = typeof input.company_id === 'string' ? input.company_id.trim() : '';
  return out;
}

// The ads to show in a place today, in turn order. companyIds: the person's,
// tablet's or office screen's companies. An ad for one company shows only to
// that company's people, buses and screens; one with no company, to everyone.
export function servingAds(rows: any[], { place, companyIds = [] as string[], today = adToday() }: { place: AdPlace; companyIds?: string[]; today?: string }) {
  const mine = new Set(companyIds.filter(Boolean));
  return (Array.isArray(rows) ? rows : [])
    .filter((ad) => ad && adState(ad, today) === 'live' && adPlaces(ad).includes(place) && (!ad.company_id || mine.has(ad.company_id)))
    .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || String(a.created_date || '').localeCompare(String(b.created_date || '')));
}

// What a screen needs of an ad. A video shows on bus tablets and office TVs;
// the passenger app shows the picture.
export function publicAd(ad: any, place: AdPlace) {
  return {
    id: ad.id, title: ad.title || '', message: ad.message || '',
    image_url: /^https:\/\//.test(ad.image_url || '') ? ad.image_url : '',
    // An uploaded video is stored privately (storage://private/…); every
    // function reply turns that into a link that works for a day.
    ...(place === 'passenger' ? {} : { video_url: /^(https:\/\/|storage:\/\/private\/)/.test(ad.video_url || '') ? ad.video_url : '' }),
    link: /^https:\/\//.test(ad.link || '') ? ad.link : '',
    seconds: adSeconds(ad),
  };
}

// Views a screen reports as { [ad id]: times shown }, kept to ads it was
// sent and to a sane number per report.
export function cleanViews(input: any, allowed: Set<string>, max = 500): Array<[string, number]> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return [];
  const out: Array<[string, number]> = [];
  for (const [id, raw] of Object.entries(input).slice(0, 50)) {
    const n = Math.floor(Number(raw));
    if (allowed.has(id) && Number.isFinite(n) && n > 0) out.push([id, Math.min(n, max)]);
  }
  return out;
}

// Adds to an ad's counts (tt_ad_count: one atomic step, so busy screens
// don't lose any). Counting never stops a screen from working.
export async function countAd(sr: any, adId: string, place: AdPlace, views: number, taps: number) {
  if (typeof sr?.countAd !== 'function') return false;
  try { await sr.countAd(adId, place, views, taps); return true; } catch { return false; }
}
