# Transport operators

TransitTrack runs more than one transport business. Each one is a **transport
operator** (`TransportOperator`, table `transport_operator`) with its own admins,
mechanics, buses, drivers, tablets, passengers and client companies. McSween
Transport is the default operator (`op-mcsween`, `is_default`) and the platform
owner: login, the App Store listing and the website stay McSween's, and
[main admins](main-admins.md) run the platform.

## How records belong to an operator

- `operator_id` is on every business table (70 of them). Not on the app's own
  logs: ClientError, JobRun, VerificationAttempt, OfficeDisplayPairing.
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

## Still to do before a second operator is added

1. **Other server functions and scheduled jobs.** Functions other than
   `entityAccess` (reports, backups, Live fleet, messaging, the daily reminders,
   user roles) still read across operators. Each gets the same split. Until then
   there is only one operator, so nothing can cross.
2. **Add operator screen** for main admins: create an operator, invite its first
   admin, and switch which operator a main admin is looking at.
3. **Logo slots**: an operator's logo where the app has one, McSween's when empty.
4. **Billing** per operator.
