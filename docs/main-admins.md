# Main admins

A **main admin** is an admin with the main admin switch on (`User.platform_owner`).
It is McSween Transport's owner, plus anyone the owner adds to help. Other admins
keep all the everyday work: jobs, buses, drivers, routes, passengers, companies,
users, the Workshop, reports, Live fleet (bus cameras and saved clips included),
and running sign-up days and office displays on what is already set up.

## Only main admins

| Area | In the app | On the server |
|---|---|---|
| Kiosk tablets: set up, register, pair, renew passes, revoke, remove, send updates, network, GPS and kiosk controls, a tablet's screen | Other admins see Admin → Kiosk tablets as status only (online, battery, version, pass) | `entityAccess` KioskDevice writes and pairing codes, `manageAccessCodes` tablet actions, `tabletControl`, `kioskNetwork`, `helperRelease`, `tabletSupport` screen view |
| App errors | Hidden; Live fleet doesn't load them | ClientError reads and changes; error emails go to main admins only |
| Change history | Hidden | AuditLog reads (everyone's edits are still recorded) |
| Sign-up iPads: connect and disconnect | Other admins run the sign-up day on the iPads already connected (what they show, videos) | `signupKiosk` `pair_start`, `remove` |
| Office displays: add, change, pair, revoke, delete | Other admins open, blank and close displays and start their cameras | `officeDisplay` `save`, `delete`, `revoke`, `pair_approve` |
| Data manager | Hidden | Front-desk sign-ins, which only the Data manager shows, are read by main admins only. Its other lists are the ones everyday screens use |
| Notifications and email settings | Hidden | `notificationSettings` |
| Ads | Hidden | The `ads` function's list and changes (docs/ads.md); company managers can still change their own company's ads through the data layer |
| Desktop app download | Hidden | — |
| System checks | — | `checkDurableWrites`, `checkAtomicStore` |

A hidden section opened from an old link says "Only a main admin can open this".
The list of sections is `MAIN_ADMIN_SECTIONS` in `src/lib/mainAdmin.js`; the server
check is `isMainAdmin` in `base44/shared/mainAdmin.ts`. Company managers can no
longer pair or remove tablets through the server either (they never had a screen
for it), nor connect sign-up iPads; their company join code is unchanged.

## Giving or taking away main admin

Admin → Users. Only a main admin sees the **Main admin** switch, on admin rows.

- It goes to admins only. Make the person an admin first.
- There is always at least one main admin: the last one can't be switched off,
  deleted, or delete their own account.
- Only a main admin can change or remove a main admin's account. To change a main
  admin's role, switch main admin off first.
- The switch is never set through the ordinary user update; only through
  `accessRoles` `set_main_admin`, which writes a change-history entry.

## First main admin

The column starts off for everyone (`supabase/migrations/*_main_admin.sql`). The
owner's account is switched on once, by hand, in the database, before the change
that uses it goes live, so the owner is never locked out.
