// Transport operators (docs/operators.md). Every business record has an
// operator_id. Admins and mechanics work inside their own operator: they read
// only its records, what they create is its, and they can't link a record to
// another operator's. Company managers, drivers, passengers and tablets are
// tied to one company, so to one operator, already.
//
// entityAccess and the other functions an admin or mechanic calls all use this
// file, so the rule is the same everywhere.

// Tables without an operator: the app's own logs and the operator list itself.
export const NO_OPERATOR = new Set(['ClientError', 'JobRun', 'VerificationAttempt', 'OfficeDisplayPairing', 'TransportOperator', 'OwnerCode', 'PlatformBill', 'PlatformAlertSetting', 'RetentionSetting']);
// Tables with an operator that are still shared across operators: main admins'
// areas (change history, front-desk sign-ins), ads (shown to everyone), each
// person's own push tokens and the one maintenance-settings record.
export const SHARED_ACROSS_OPERATORS = new Set(['AuditLog', 'FrontDeskSignIns', 'Advertisement', 'PushToken', 'MaintenanceSettings']);

export const OTHER_OPERATOR = 'That belongs to another operator';

// The operator a main admin is looking at, when they switched to another one
// (functions/operators switch); '' otherwise. Their alerts and emails still
// follow their own operator_id.
export function viewingOperator(user: any): string {
  const mainAdmin = user?.role === 'admin' && user?.platform_owner === true && user?.disabled !== true;
  return mainAdmin && typeof user.viewing_operator_id === 'string' ? user.viewing_operator_id : '';
}

// The operator an admin or mechanic works in (for a main admin, the one they
// are looking at); '' for everyone else, and for an account with no operator
// yet (before the operators migration has run), who is not split, as before.
export function operatorOf(user: any): string {
  if (!user || !['admin', 'mechanic'].includes(user.role)) return '';
  return viewingOperator(user) || (typeof user.operator_id === 'string' ? user.operator_id : '');
}

export function splitByOperator(name: string): boolean {
  return !NO_OPERATOR.has(name) && !SHARED_ACROSS_OPERATORS.has(name);
}

// True when this person may see this record: not split, the record has no
// operator, or it is their operator's.
export function sameOperator(user: any, row: any): boolean {
  const op = operatorOf(user);
  return !op || !row?.operator_id || row.operator_id === op;
}

// Links a record can make to another record, which must be the same operator's.
export const OPERATOR_LINKS: Record<string, string> = {
  company_id: 'Company', vehicle_id: 'Vehicle', driver_id: 'Driver', route_id: 'Route', pickup_route_id: 'Route', client_id: 'Client',
  guide_id: 'VehicleGuide', job_id: 'WorkshopJob', part_id: 'Part', trip_id: 'Trip', fault_id: 'Fault', inspection_id: 'Inspection',
  template_id: 'InspectionTemplate', catalogue_group_id: 'CatalogueGroup', assigned_mechanic_id: 'User',
};
// And lists of links (the models a part fits, the buses a checklist is for).
export const OPERATOR_LINK_LISTS: Record<string, string> = {
  guide_ids: 'VehicleGuide', driver_vehicle_ids: 'Vehicle', vehicle_ids: 'Vehicle', company_ids: 'Company',
};

function operatorError(): Error {
  return Object.assign(new Error(OTHER_OPERATOR), { status: 403 });
}

// Throws 403 when data links to another operator's record. `db` is the
// unsplit database, so a link to a record the person can't see is still found.
export async function checkOperatorLinks(db: any, operatorId: string, data: any): Promise<void> {
  if (!operatorId || !data || typeof data !== 'object') return;
  const links: [string, string][] = [];
  for (const [field, entity] of Object.entries(OPERATOR_LINKS))
    if (typeof data[field] === 'string' && data[field]) links.push([entity, data[field]]);
  for (const [field, entity] of Object.entries(OPERATOR_LINK_LISTS)) {
    if (!Array.isArray(data[field])) continue;
    for (const id of data[field].slice(0, 200)) if (typeof id === 'string' && id) links.push([entity, id]);
  }
  for (const [entity, id] of links) {
    const row = await db[entity].get(id).catch(() => null);
    if (row?.operator_id && row.operator_id !== operatorId) throw operatorError();
  }
}

function notFound(name: string): Error {
  return Object.assign(new Error(`${name} not found`), { status: 404 });
}

function splitTable(db: any, api: any, name: string, op: string) {
  const mine = (row: any) => !row?.operator_id || row.operator_id === op;
  const own = async (id: string) => {
    const row = await api.get(id);
    if (row && !mine(row)) throw notFound(name);
    return row;
  };
  const stamp = async (data: any) => {
    await checkOperatorLinks(db, op, data);
    return { ...data, operator_id: op };
  };
  const changes = async (data: any) => {
    await checkOperatorLinks(db, op, data);
    const { operator_id: _ignored, ...rest } = data || {};
    return rest;
  };
  return {
    list: (...args: unknown[]) => api.filter({ operator_id: op }, ...args),
    filter: (query: any = {}, ...args: unknown[]) => api.filter({ ...(query || {}), operator_id: op }, ...args),
    get: own,
    create: async (data: any) => api.create(await stamp(data)),
    bulkCreate: async (list: any[]) => api.bulkCreate(await Promise.all((list || []).map(stamp))),
    update: async (id: string, data: any) => { await own(id); return api.update(id, await changes(data)); },
    delete: async (id: string) => { await own(id); return api.delete(id); },
  };
}

// The database as this person may use it. For an admin or mechanic, each
// split table reads only their operator's records, another operator's record
// is "not found", creates are stamped with their operator and links to
// another operator's records are refused. Anyone else gets `db` unchanged.
// Keep `db` itself for checks that must see everyone (is this email taken?).
export function forOperator(db: any, user: any): any {
  return forOperatorId(db, operatorOf(user));
}

// The same, for a known operator ('' for the database unchanged): a scheduled
// job working through one operator at a time, or office staff with a custom
// role, who work inside their account's operator.
export function forOperatorId(db: any, op: string): any {
  if (!op) return db;
  const tables = new Map<string, unknown>();
  return new Proxy({}, {
    get(_target, name) {
      const api = db[name as any];
      if (typeof name !== 'string' || !api || !splitByOperator(name)) return api;
      if (!tables.has(name)) tables.set(name, splitTable(db, api, name, op));
      return tables.get(name);
    },
  });
}

// The admins who hear about this operator's business: its own admins, and for
// a record with no operator (before the migration) every admin.
export async function operatorAdmins(db: any, operatorId: string, limit = 200): Promise<any[]> {
  const query: any = { role: 'admin' };
  if (operatorId) query.operator_id = operatorId;
  const rows = await db.User.filter(query, '-created_date', limit);
  return rows.filter((row: any) => row?.disabled !== true);
}

// The operator a company belongs to; '' when unknown (no company, or a company
// from before the operators migration).
export async function companyOperator(db: any, companyId: unknown): Promise<string> {
  if (typeof companyId !== 'string' || !companyId) return '';
  const company = await db.Company.get(companyId).catch(() => null);
  return typeof company?.operator_id === 'string' ? company.operator_id : '';
}

// Whether this account hears about that operator's business: admins and
// mechanics of that operator only (an account with no operator yet hears
// everything, as before). Anyone else is decided by the caller (a company
// manager by their company, a passenger by their bus).
export function inOperatorOffice(user: any, op: string): boolean {
  if (!op || !['admin', 'mechanic'].includes(user?.role)) return true;
  return !user.operator_id || user.operator_id === op;
}

// A whole client whose service-role database is split for this person, for a
// function that hands `base44` to many helpers. `asServiceRole.everyone` keeps
// the unsplit database for checks that must see every operator (is this card
// or username taken?), and `asServiceRole.operatorId` says which operator.
export function clientForOperator(client: any, user: any): any {
  const op = operatorOf(user);
  if (!op) return client;
  const everyone = client.asServiceRole.entities;
  return { ...client, asServiceRole: { ...client.asServiceRole, entities: forOperatorId(everyone, op), everyone, operatorId: op } };
}

// The operators a scheduled job works through, one at a time: every active
// operator, or [''] (everything at once, as before) when there are none yet.
// An admin or mechanic who runs a job by hand gets their own operator only.
export async function operatorsToRun(db: any, user: any): Promise<string[]> {
  const own = operatorOf(user);
  if (own) return [own];
  const rows = await db.TransportOperator.filter({ status: 'active' }, 'created_date', 500).catch(() => []);
  const ids = (rows || []).map((row: any) => row?.id).filter((id: any) => typeof id === 'string' && id);
  return ids.length ? ids : [''];
}

// A paused operator (Admin → Transport operators → Pause): its admins and
// mechanics can't use the office screens until a main admin switches it back
// on. Its buses, tablets and passengers keep working. Main admins are never
// paused. Remembered for a minute per server instance.
export const OPERATOR_PAUSED = "Your transport operator's account is paused. Contact McSween Transport.";
const pausedOperators = new Map<string, { at: number; paused: boolean }>();
export async function operatorPaused(db: any, user: any): Promise<boolean> {
  const op = operatorOf(user);
  if (!op || viewingOperator(user) || (user?.role === 'admin' && user?.platform_owner === true)) return false;
  const known = pausedOperators.get(op);
  if (known && Date.now() - known.at < 60_000) return known.paused;
  const row = await db.TransportOperator.get(op).catch(() => null);
  const paused = row?.status === 'suspended' || row?.status === 'closed';
  pausedOperators.set(op, { at: Date.now(), paused });
  return paused;
}
