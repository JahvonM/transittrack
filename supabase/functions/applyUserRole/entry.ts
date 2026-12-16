import { createClientFromRequest } from '../_shared/base44-compat.ts';
import { hasMainAdminSwitch } from '../_shared/mainAdmin.ts';

// Self-service role selection is limited to non-privileged roles.
// The privileged 'company' (fleet operator) role must be granted by an admin
// through a separate admin-gated flow — never self-assigned at registration.
const ALLOWED_ROLES = ["driver", "staff"];

export default async function applyUserRole(req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => { const s = e?.status ?? e?.response?.status; if (s === 401 || s === 403) return null; throw e; }); // no session: signed out; an outage stays an error
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const body = await req.json();
    const role = body?.role;
    if (!ALLOWED_ROLES.includes(role)) {
      return Response.json(
        { error: 'Invalid role.' },
        { status: 400 }
      );
    }
    // Fetch the authoritative role server-side — never trust the client token's snapshot.
    const fresh = await base44.asServiceRole.entities.User.get(user.id);
    const isAdmin = fresh.role === 'admin';
    // A main admin stays an admin until the main admin switch is off (Admin → Users).
    if (hasMainAdminSwitch(fresh)) {
      return Response.json({ error: 'Switch off main admin first, then change the role' }, { status: 409 });
    }
    // Only an admin, or a brand-new user (default role) setting their role once during
    // registration, may set it. Anyone already assigned a role must ask an admin.
    // New accounts start with the platform's default role "user", so that counts
    // as not chosen yet; refusing it left every registration on the default role.
    const notChosenYet = !fresh.role || fresh.role === 'user' || fresh.role === 'passenger';
    if (!isAdmin && !notChosenYet) {
      return Response.json(
        { error: 'Your role is already set. Contact an admin to change it.' },
        { status: 403 }
      );
    }
    await base44.asServiceRole.entities.User.update(user.id, { role });
    return Response.json({ success: true, role });
  } catch (error) {
    return Response.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}