import { withLock } from './atomicOps.ts';

// The owner's removal code (docs/operators.md): what closing, reopening or
// deleting a transport operator asks for. A main admin sets it once; changing
// it needs the current code, so only whoever knows it can. It is kept only as
// a slow one-way scramble (PBKDF2, a fresh salt each time it is set), never as
// the code itself, and nothing ever sends it back. Wrong tries count together,
// whoever makes them: after 5 in 15 minutes it waits.

const OWNER_CODE_PURPOSE = 'operator-removal';
const OWNER_CODE_SCOPE = 'owner-code';
const OWNER_CODE_ITERATIONS = 600000;
const ownerCodeRefuse = (status: number, message: string) => { throw Object.assign(new Error(message), { status }); };

export const OWNER_CODE_WRONG = 'That removal code is wrong';
export const OWNER_CODE_LOCKED = 'Too many wrong removal codes. Wait 15 minutes, then try again.';
export const OWNER_CODE_UNSET = 'Set your removal code first (Transport operators → Removal code)';

async function ownerCodeDigest(code: string, salt: string, iterations: number): Promise<string> {
  let bytes: Uint8Array;
  try {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations, hash: 'SHA-256' }, key, 256);
    bytes = new Uint8Array(bits);
  } catch {
    // Some hosted WebCrypto runtimes reject PBKDF2: same salt, work factor and output in plain JavaScript.
    const { pbkdf2Async } = await import('npm:@noble/hashes@1.8.0/pbkdf2');
    const { sha256 } = await import('npm:@noble/hashes@1.8.0/sha256');
    bytes = await pbkdf2Async(sha256, new TextEncoder().encode(code), new TextEncoder().encode(salt), { c: iterations, dkLen: 32 });
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function ownerCodeSame(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const ownerCodeSalt = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

// '' when the code may be used, else why not.
export function ownerCodeProblem(code: unknown): string {
  if (typeof code !== 'string' || code.length < 6) return 'Use at least 6 characters';
  if (code.length > 64) return 'Use at most 64 characters';
  if (code.trim() !== code) return 'Leave no spaces at the start or end';
  if (/^(.)\1+$/.test(code)) return 'Don’t use the same character over and over';
  return '';
}

async function ownerCodeRow(db: any) {
  return (await db.OwnerCode.filter({ purpose: OWNER_CODE_PURPOSE }, '-updated_date', 1).catch(() => []))[0] || null;
}

export async function ownerCodeIsSet(db: any): Promise<boolean> {
  const row = await ownerCodeRow(db);
  return Boolean(row?.code_hash);
}

// 'ok', 'wrong', 'locked' (too many wrong tries) or 'unset'.
export function checkOwnerCode(db: any, code: unknown): Promise<'ok' | 'wrong' | 'locked' | 'unset'> {
  return withLock(OWNER_CODE_SCOPE, async () => {
    const recent = await db.VerificationAttempt.filter({ scope: OWNER_CODE_SCOPE }, '-created_date', 5).catch(() => []);
    if (recent.filter((r: any) => Date.parse(r.attempted_at) > Date.now() - 15 * 60_000).length >= 5) return 'locked';
    const row = await ownerCodeRow(db);
    if (!row?.code_hash) return 'unset';
    const ok = typeof code === 'string' && code.length > 0 && code.length <= 64
      && ownerCodeSame(await ownerCodeDigest(code, row.salt, Number(row.iterations) || OWNER_CODE_ITERATIONS), row.code_hash);
    if (!ok) await db.VerificationAttempt.create({ scope: OWNER_CODE_SCOPE, attempted_at: new Date().toISOString() });
    return ok ? 'ok' : 'wrong';
  });
}

// Throws the matching refusal unless the code is right.
export async function requireOwnerCode(db: any, code: unknown): Promise<void> {
  const result = await checkOwnerCode(db, code);
  if (result === 'unset') ownerCodeRefuse(409, OWNER_CODE_UNSET);
  if (result === 'locked') ownerCodeRefuse(429, OWNER_CODE_LOCKED);
  if (result !== 'ok') ownerCodeRefuse(403, OWNER_CODE_WRONG);
}

// Set the code the first time, or change it with the current one.
export async function setOwnerCode(db: any, { code, current, by }: { code: unknown; current?: unknown; by: string }): Promise<'set' | 'changed'> {
  const problem = ownerCodeProblem(code);
  if (problem) ownerCodeRefuse(400, problem);
  const row = await ownerCodeRow(db);
  if (row?.code_hash) await requireOwnerCode(db, current);
  const salt = ownerCodeSalt();
  const fields = { purpose: OWNER_CODE_PURPOSE, code_hash: await ownerCodeDigest(code as string, salt, OWNER_CODE_ITERATIONS), salt, iterations: OWNER_CODE_ITERATIONS, set_by_name: by, set_at: new Date().toISOString() };
  if (row) await db.OwnerCode.update(row.id, fields);
  else await db.OwnerCode.create(fields);
  return row?.code_hash ? 'changed' : 'set';
}
