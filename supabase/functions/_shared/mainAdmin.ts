// Main admins: McSween Transport's owner, and anyone the owner adds to help.
// They are admins who also set up kiosk tablets, see the app's errors, the
// audit log, raw data and email settings, manage ads and download the desktop
// app. Other admins run the day-to-day (jobs, buses, drivers, passengers) and
// see the tablets' status only.
//
// The switch is User.platform_owner. Only a main admin can turn it on or off
// (accessRoles set_main_admin), and it counts only while the person is an admin.

export const MAIN_ADMINS_ONLY = 'Only a main admin can do this';

export function isMainAdmin(user: any): boolean {
  return user?.role === 'admin' && user?.platform_owner === true && user?.disabled !== true;
}

// The switch itself, whatever the role. An account with it on is protected:
// only a main admin changes or removes it, and it stays an admin until the
// switch is off, so a left-over switch can never come back to life.
export function hasMainAdminSwitch(user: any): boolean {
  return user?.platform_owner === true;
}

// 403 for anyone who is not a main admin; null when they are.
export function mainAdminsOnly(user: any): Response | null {
  return isMainAdmin(user) ? null : Response.json({ error: MAIN_ADMINS_ONLY }, { status: 403 });
}

// The other main admins still able to sign in. Used so the last main admin
// cannot be switched off, demoted or deleted.
export async function otherMainAdmins(db: any, userId: string): Promise<any[]> {
  const rows = await db.User.filter({ role: 'admin', platform_owner: true }, '-created_date', 100);
  return rows.filter((row: any) => row.id !== userId && isMainAdmin(row));
}
