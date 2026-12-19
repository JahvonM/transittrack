// Main admins (base44/shared/mainAdmin.ts): McSween Transport's owner and
// anyone the owner adds to help. Only they open these Admin sections. Other
// admins don't see them in the menu, the search or Settings, and a direct
// link says who can open it. The server refuses them as well.
export const MAIN_ADMIN_SECTIONS = new Set(["platform", "operators", "desktop-app", "ads", "notifications", "app-errors", "audit", "data"]);

export const isMainAdmin = (user) => user?.role === "admin" && user?.platform_owner === true && user?.disabled !== true;

// The switch itself, whatever the role: such an account is changed only by a main admin.
export const hasMainAdminSwitch = (user) => user?.platform_owner === true;

export const canOpenSection = (user, section) => !MAIN_ADMIN_SECTIONS.has(section) || isMainAdmin(user);
