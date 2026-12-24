// Sign-up day iPads (functions signupKiosk): the hotel's rules for who can
// sign up on them. A staff number list, checked off, flagged or required, and
// whether every sign-up waits for the desk to approve it.

export const SIGNUP_CHECKS = ['off', 'flag', 'require'] as const;
export const MAX_STAFF_IDS = 5000;
// Sign-ups one iPad can make in an hour.
export const SIGNUPS_PER_HOUR = 60;
// An iPad stays connected this long, then needs a new QR.
export const SIGNUP_CONNECTION_MS = 3 * 86400_000;
// An iPad may add a photo for an account it made this recently.
export const PHOTO_WINDOW_MS = 30 * 60_000;

// A staff number as compared: no spaces or dashes, capitals.
export const staffIdKey = (value: unknown) => String(value ?? '').replace(/[\s\-_.]/g, '').toUpperCase().slice(0, 40);

// Staff numbers from a pasted list or an array: one per line, or separated
// by commas or semicolons. Each once, at most MAX_STAFF_IDS.
export function cleanStaffIds(input: unknown): string[] {
  const parts = Array.isArray(input) ? input : String(input ?? '').split(/[\n\r,;\t]+/);
  const out = new Set<string>();
  for (const p of parts) {
    const k = staffIdKey(p);
    if (k) out.add(k);
    if (out.size >= MAX_STAFF_IDS) break;
  }
  return [...out];
}

export const cleanCheck = (value: unknown) => (SIGNUP_CHECKS as readonly string[]).includes(String(value)) ? String(value) : 'off';

// What happens to a sign-up: 'refuse' (not on a required list), 'wait'
// (with why) or 'go'.
export function signupDecision(company: any, employeeId: unknown): { outcome: 'go' | 'wait' | 'refuse'; reason?: 'not_on_list' | 'approval_on' } {
  const check = cleanCheck(company?.signup_check);
  const ids = Array.isArray(company?.signup_staff_ids) ? company.signup_staff_ids : [];
  if (check !== 'off' && ids.length) {
    const key = staffIdKey(employeeId);
    const onList = !!key && ids.some((id: unknown) => staffIdKey(id) === key);
    if (!onList && check === 'require') return { outcome: 'refuse', reason: 'not_on_list' };
    if (!onList) return { outcome: 'wait', reason: 'not_on_list' };
  }
  if (company?.signup_approval === true) return { outcome: 'wait', reason: 'approval_on' };
  return { outcome: 'go' };
}
