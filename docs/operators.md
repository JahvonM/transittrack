# Transport operators

TransitTrack runs more than one transport business. Each one is a **transport
operator** (`TransportOperator`, table `transport_operator`) with its own admins,
mechanics, buses, drivers, tablets, passengers and client companies. McSween
Transport is the default operator (`op-mcsween`, `is_default`) and the platform
owner: login, the App Store listing and the website stay McSween's, and
[main admins](main-admins.md) run the platform.

## How records belong to an operator

- `operator_id` is on every business table (73 of them). Not on the app's own
  logs: ClientError, JobRun, VerificationAttempt, OfficeDisplayPairing.
- A table added later gets it in its own migration, with the same backfill and
  trigger: the staff schedule's shifts, staff weeks and holiday changes in
  `20261213145635_staff_schedule_operators.sql`, and 3D bus scans in
  `20261214154336_vehicle_3d_scan_operator.sql` (their photos, model and job
  hang off the scan). `tools/operator-check.mjs` fails if any table with a
  `company_id` has no `operator_id`, so a new feature's table can't be missed;
  it runs the 3D scan tables too, on small stand-ins for Supabase's sign-in
  users and storage buckets.
- The migration `20261211135200_operator_backfill.sql` gives every record that
  existed before operators to McSween Transport, without touching anything else
  (`updated_date` and stock triggers are switched off while it fills the column).
- After that, the database trigger `tt_fill_operator()` fills `operator_id` on
  every new record that doesn't name one: from its company, else its bus, else
  its driver, else its user, else the default operator. So records created by any
  server function (bookings, sign-ups, the driver tablet, scheduled jobs) land with
  the right operator without each function knowing about operators.
- The app never sets `operator_id`: it isn't a field the app may write or search on.

## Who sees what (`entityAccess`)

| Who | What they see and change |
|---|---|
| Admins and mechanics | Only their own operator's records. Another operator's record reads as "not found"; what they create is their operator's; a record can't be linked to another operator's company, bus, driver, route, client, part, model page, job or user ("That belongs to another operator") |
| Main admins | The same, for now: their own operator (McSween). An operator switcher comes with the Add operator screen |
| Company managers, drivers, passengers | Unchanged: their own companies, which each belong to one operator |
| An account with no operator yet | Not split, exactly as before (only during the moments between the migration and the new functions going live) |

Not split by operator: the app's errors, change history and front-desk sign-ins
(main admins' areas), ads, each person's own push tokens and the one
maintenance-settings record.

`npm test` covers this in `src/lib/__tests__/operators.test.js`; the migration and
trigger are tested on a real Postgres by `tools/operator-check.mjs` (CI workflow
`operators.yml`).

## Server functions, alerts and scheduled jobs (step 3)

The functions an admin or mechanic calls use the same rule through
`forOperator(db, user)` in `base44/shared/operators.ts`. It wraps the database
for one operator: lists and searches read only its records, another operator's
record is "not found", what is created is its, and links to another operator's
records are refused. For anyone else it is the database unchanged.
`clientForOperator` does the same for a function that hands its whole client to
many helpers (cards).

| Area | What changed |
|---|---|
| Roles, companies, drivers, billing, bookings, day-off requests, passenger cases, backups, cards, access codes, driver PINs, route stops, tracking links, staff schedule | Their own operator's records only. Each operator numbers its own invoices |
| Office displays | Admins see their own operator's displays; a display shows only its own operator's buses |
| Sign-up iPads, front-desk check-ins, tablets (control, network, recordings, remote support) | Their own operator's hotels and tablets only |
| Company delete and recover | Only a company of their operator, or what one of theirs left behind |
| Emails and alerts to the office: new bookings and company job requests, passenger cases, new accounts, job progress, driver SOS and dispatch, office messages | To the admins (and for workshop alerts, mechanics) of the operator the record belongs to |
| Weekly report, inspection and maintenance reminders | One per operator, from its own records, to its own people. Switched-off admins get none. An admin running one by hand gets their own operator's |

Checks that must see every operator still do: usernames, join and pairing
codes, and card numbers stay unique across the platform. A card held in
another operator reads as "already assigned to another operator", never by name.

A passenger's, driver's or company manager's account moves to the operator of
the company they join (`20261212160000_user_follows_company.sql`), so it shows to
that operator's admins. Admin and mechanic accounts never move by themselves.

Still shared, on purpose: notification and email settings, the app's errors and
the change history (main admins' platform areas), and the route travel-time
job (calculations only). Emails still carry the McSween Transport name; an
operator's own name and logo come with the logo slots.

`npm test` covers this in `src/lib/__tests__/operatorFunctions.test.js`, and
`tools/operator-check.mjs` checks the account rule on a real Postgres.

## Adding and running operators (step 4)

Admin → All tools → **Transport operators** (main admins only; the `operators`
function):

- **Add operator**: a name (unique) and, optionally, a logo link.
- **Look at this operator**, the row of operators at the top of the main
  admin's dashboard (Overview), or the operator menu in the header: the whole
  console shows that operator's records, and what a main admin adds there is
  theirs. **Every move to another operator asks for your removal code** (below;
  `switch` checks it on the server, with the same 5-wrong-tries wait). Going
  back to your own never does. A banner says so, with **Back to your own**.
  Only what they look at changes (`User.viewing_operator_id`): their own
  account, alerts and emails stay McSween Transport's. Only a main admin's
  switch counts, and the app can't set it.
- **Add an admin**: makes an existing account an admin of that operator. For
  someone new, look at the operator and create their account in Users.
- **Pause**: its admins and mechanics can't use the office screens until it is
  switched back on (their account still loads, and says so). Its buses, tablets
  and passengers keep working. McSween Transport can't be paused.

Users → **Create account** is made by the server (`accessRoles create_account`),
so the new account belongs to the creating admin's operator (for a main admin,
the one they look at) from the start. One email is one account across every
operator. They confirm their email with the one-time code.

`npm test` covers this in `src/lib/__tests__/operatorAdmin.test.js`, and the
browser in `e2e/operators.spec.js`.

## Logo slots (step 5)

Once someone is signed in, the app's logo spots show their transport operator's
name, and its logo beside McSween Transport's, the operator's first
(`OperatorLogo`, `OperatorName` in `src/components/OperatorBrand.jsx`):
the admin console, the company portal, the passenger app, the Workshop and the
parts kiosk, and the driver phone when the driver's company has no logo of its
own. McSween Transport's logo stays on its own when they belong to McSween
Transport, their operator has no logo, or the logo doesn't load.

McSween Transport only, on purpose: sign-in, the website, the app stores,
public ride tracking and shared journeys, the legal pages and the loading
screen. The logo is a picture uploaded from the device in Admin → Transport operators → Add or Change (PNG, JPG or WebP, under 5 MB), with a preview of how its people will see it.

## App themes and colour

Each operator can have one of four whole-app themes, with its own colour on top
(`TransportOperator.app_theme`, `accent_color`; `src/lib/appThemes.js`,
`src/appThemes.css`):

| Theme | Light or dark | Looks like |
|---|---|---|
| Sea | Dark | Deep sea-blue, the website's look |
| Midnight | Dark | Near black |
| Daylight | Light | White pages |
| Sand | Light | Warm cream, a warm brown menu and a terracotta highlight when there's no colour |

- **Where it's set**: Admin → Overview → Customise → Theme & picture, by the
  operator's admins (`save_look`), or by a main admin in Transport operators →
  Add or Change (`create`, `update`). **Each person chooses** (no theme) keeps
  things as they were.
- **Who sees it**: everyone signed in to that operator: the admin console, the
  company portal, the staff and passenger apps, the driver phone and the
  Workshop. The driver phone's own screens stay dark in the light themes, as
  they are now.
- **The theme beats their own choice**. While it is on, Account → Appearance
  says the operator sets it, with no mode or colour to pick, and the driver's
  Dark screens switch goes. Their own choices are kept and come back if the
  theme is taken off.
- **McSween Transport only, on purpose**: sign-in, the website and the bus
  tablets keep McSween Transport's look. The device remembers the last theme
  (`tt-app-theme`) so a reload starts in it, only while someone is signed in.

`npm test` covers saving in `src/lib/__tests__/operatorAdmin.test.js`, and the
browser in `e2e/app-themes.spec.js`.

## Billing (step 6)

Admin → Transport operators shows, for each operator other than McSween
Transport:

- its plan and monthly price, where its bills go and a note (**Billing**);
- the last day it has paid for, with **Paid**, **Due soon** (within 7 days),
  **Overdue** or **No payment yet** (`base44/shared/operatorBilling.ts`);
- its usage: admins, companies, buses, drivers, passengers and trips this month.

Payments are taken outside the app (bank transfer, card, cash). **Record a month
paid** moves the paid-until day on a month (from today when they were behind)
and writes it to the change history. Pause an operator that doesn't pay.

Not built: taking card payments in the app, and sending bills. Both need a
payment provider account in McSween Transport's name (for example Stripe or
a local card processor) and the owner's decision on which.

## Removing an operator (your removal code)

Admin → Transport operators. Every step asks for **your removal code**, and so
does looking at another operator:
- **Set it** once in the Removal code panel. It's kept only as a slow one-way
  scramble (PBKDF2, `base44/shared/ownerCode.ts`, table `owner_code`), never as
  the code, and nothing shows or sends it. Changing it needs the current code,
  so only whoever knows it can. 5 wrong codes in 15 minutes and it waits.
- **Close** an operator: its accounts are switched off (signing in and every
  request are refused), its tablets and office displays are switched off, and
  anyone looking at it goes back to their own operator. **Its records are
  kept.** Main admins are never switched off. It shows as Closed.
- **Reopen** a closed one: exactly the accounts, tablets and displays that
  closing switched off come back (`closed_account_ids`, `closed_device_ids`).
- **Delete everything** of a closed one: type its name and the code. In one
  transaction (`tt_delete_operator`) every record whose `operator_id` is that
  operator goes, in every table that has one, then the operator; then its
  people's sign-ins are removed so their emails can sign up again. Files they
  uploaded stay in storage, no longer linked. This can't be undone.

McSween Transport can never be closed or deleted, and an operator a main admin
belongs to can't be deleted. Close, reopen and delete run in the database
(`tt_close_operator`, `tt_reopen_operator`, `tt_delete_operator`), callable
only by the server. `tools/operator-check.mjs` checks all three on a real
Postgres; `src/lib/__tests__/operatorRemoval.test.js` checks the code and the
function.

If the code is forgotten, it can only be cleared directly in the database
(delete the `owner_code` row), then set again.

## Still to do

1. Bus and sign-up tablets still show McSween Transport's logo (they have no
   signed-in person); they can show their operator's once the tablet pass
   carries it.
2. Taking payments in the app (see Billing).
