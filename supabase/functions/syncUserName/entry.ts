import { createClientFromRequest } from '../_shared/base44-compat.ts';

// Backward-compatible entry point for older clients that still request a
// separate name sync. Current clients save and synchronize in one RPC.
export default async function (req) {
 try {
  const base44 = createClientFromRequest(req);
  const user = await base44.auth.me();
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

  const name = String(user.display_name || user.full_name || '').trim();
  if (!name) return Response.json({ ok: true, name: '' });
  await base44.asServiceRole.updateUserProfile(user.id, { display_name: name });
  return Response.json({ ok: true, name });
 } catch (error) {
  // auth.me() throws when nobody is signed in: that's a 401, not a server error.
  const status = error?.status ?? error?.response?.status;
  if (status === 401 || status === 403) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  return Response.json({ error: error.message }, { status: 500 });
 }
}