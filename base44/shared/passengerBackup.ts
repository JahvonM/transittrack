// The passenger backup (Admin -> Passengers -> Backup): what goes in the Excel
// file, how each cell reads back, and how a restore is planned. Shared by the
// passengerBackup function (which decides everything) and the Backup panel
// (which only turns the file into rows and back).
//
// Four lists, one sheet each: the passenger directory, bus cards (with the
// full card number), other card holders, and which company and bus each app
// passenger is on. Records keep their own IDs, so a restored card still
// belongs to its holder. A restore only adds what is missing and, if asked,
// puts back details that changed; it never deletes anything.

export type FieldType = 'id' | 'text' | 'lat' | 'lng' | 'bool' | 'time' | 'date' | 'uid' | 'hash';
export type Field = { key: string; label: string; type: FieldType; max?: number; required?: boolean; values?: string[] };
export type BackupTable = { entity: string; sheet: string; filter?: Record<string, unknown>; fields: Field[]; info?: { key: string; label: string }[] };

const f = (key: string, label: string, type: FieldType, extra: Partial<Field> = {}): Field => ({ key, label, type, ...extra });

export const BACKUP_TABLES: BackupTable[] = [
  {
    entity: 'Contact', sheet: 'Passengers',
    fields: [
      f('id', 'ID', 'id', { required: true }),
      f('name', 'Name', 'text', { max: 300 }),
      f('email', 'Email', 'text', { max: 320 }),
      f('phone', 'Phone', 'text', { max: 100 }),
      f('type', 'Kind', 'text', { max: 100 }),
      f('company_id', 'Company ID', 'id'),
      f('company_name', 'Company', 'text', { max: 300 }),
      f('employee_id', 'Employee ID', 'text', { max: 100 }),
      f('vehicle_id', 'Bus ID', 'id'),
      f('vehicle_name', 'Bus', 'text', { max: 300 }),
      f('pickup_name', 'Pickup spot', 'text', { max: 500 }),
      f('pickup_lat', 'Pickup latitude', 'lat'),
      f('pickup_lng', 'Pickup longitude', 'lng'),
      f('dropoff_name', 'Drop-off spot', 'text', { max: 500 }),
      f('dropoff_lat', 'Drop-off latitude', 'lat'),
      f('dropoff_lng', 'Drop-off longitude', 'lng'),
      f('nfc_card_tag', 'Older card number', 'text', { max: 100 }),
      f('access_code', 'Check-in code', 'text', { max: 100 }),
    ],
  },
  {
    entity: 'NfcCard', sheet: 'Bus cards',
    fields: [
      f('id', 'ID', 'id', { required: true }),
      f('card_uid', 'Card number', 'uid', { required: true }),
      f('card_type', 'Card type', 'text', { max: 100 }),
      f('holder_name', 'Holder', 'text', { max: 300, required: true }),
      f('holder_type', 'Holder kind', 'text', { values: ['driver', 'mechanic', 'staff', 'other'] }),
      f('holder_source', 'Holder list', 'text', { values: ['driver', 'user', 'contact', 'cardholder'] }),
      f('holder_id', 'Holder ID', 'id'),
      f('employee_id', 'Employee ID', 'text', { max: 100 }),
      f('role', 'Role', 'text', { max: 100 }),
      f('assigned_vehicle', 'Bus', 'text', { max: 300 }),
      f('company_id', 'Company ID', 'id'),
      f('company_name', 'Company', 'text', { max: 300 }),
      f('access_level', 'Access', 'text', { max: 100 }),
      f('issue_date', 'Issued', 'time'),
      f('expiry_date', 'Ends', 'date'),
      f('issued_by', 'Issued by', 'text', { max: 300 }),
      f('is_active', 'Works on the bus', 'bool'),
      f('status', 'Status', 'text', { values: ['active', 'suspended', 'lost', 'revoked', 'replaced'] }),
      f('revoked_at', 'Stopped', 'time'),
      f('revoked_by', 'Stopped by', 'text', { max: 300 }),
      f('revoke_reason', 'Why stopped', 'text', { max: 500 }),
    ],
  },
  {
    entity: 'CardHolder', sheet: 'Other card holders',
    fields: [
      f('id', 'ID', 'id', { required: true }),
      f('full_name', 'Name', 'text', { max: 300, required: true }),
      f('employee_id', 'Employee ID', 'text', { max: 100 }),
      f('role', 'Role', 'text', { max: 100 }),
      f('assigned_vehicle', 'Bus', 'text', { max: 300 }),
      f('company_id', 'Company ID', 'id'),
      f('company_name', 'Company', 'text', { max: 300 }),
      f('notes', 'Notes', 'text', { max: 4000 }),
    ],
  },
  {
    entity: 'CompanyMembership', sheet: 'App passengers', filter: { scope: 'passenger' },
    fields: [
      f('id', 'ID', 'id', { required: true }),
      f('user_id', 'Account ID', 'id', { required: true }),
      f('company_id', 'Company ID', 'id', { required: true }),
      f('vehicle_id', 'Bus ID', 'id'),
      f('vehicle_name', 'Bus', 'text', { max: 300 }),
      f('active', 'On the company', 'bool'),
      f('expires_at', 'Ends', 'time'),
      f('code_hash', 'Join code check', 'hash'),
    ],
    // Shown to help whoever reads the file; not put back.
    info: [{ key: 'user_email', label: 'Email (to read only)' }],
  },
];

export const BACKUP_SHEET_LIMIT = 5000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

// A value as the file shows it.
export function toCell(field: Field, value: unknown): string {
  if (value === null || value === undefined) return '';
  if (field.type === 'bool') return value === true ? 'Yes' : value === false ? 'No' : '';
  return String(value);
}

// A cell from the file, as the value to save, or why it can't be used.
export function fromCell(field: Field, raw: unknown): { value: unknown } | { error: string } {
  const text = String(raw ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!text) return field.required ? { error: `${field.label} is empty` } : { value: null };
  switch (field.type) {
    case 'id':
      return ID.test(text) ? { value: text } : { error: `${field.label} isn't a valid ID` };
    case 'text':
      if (field.values && !field.values.includes(text.toLowerCase())) return { error: `${field.label} "${text.slice(0, 20)}" isn't one the app knows` };
      if (field.values) return { value: text.toLowerCase() };
      return text.length > (field.max || 200) ? { error: `${field.label} is too long` } : { value: text };
    case 'lat':
    case 'lng': {
      const n = Number(text);
      const max = field.type === 'lat' ? 90 : 180;
      return Number.isFinite(n) && Math.abs(n) <= max ? { value: n } : { error: `${field.label} isn't a number between -${max} and ${max}` };
    }
    case 'bool':
      if (/^(yes|true|1|y)$/i.test(text)) return { value: true };
      if (/^(no|false|0|n)$/i.test(text)) return { value: false };
      return { error: `${field.label} should be Yes or No` };
    case 'time': {
      const t = Date.parse(text);
      return /^\d{4}-\d{2}-\d{2}/.test(text) && Number.isFinite(t) ? { value: new Date(t).toISOString() } : { error: `${field.label} isn't a date and time like 2026-12-01T09:30:00Z` };
    }
    case 'date': {
      const d = /^(\d{4}-\d{2}-\d{2})/.exec(text)?.[1];
      return d && Number.isFinite(Date.parse(d)) ? { value: d } : { error: `${field.label} isn't a date like 2026-12-01` };
    }
    case 'uid': {
      const uid = text.toUpperCase().replace(/[\s:.-]/g, '');
      return /^[0-9A-F]{4,32}$/.test(uid) ? { value: uid } : { error: `${field.label} "${text.slice(0, 24)}" isn't a card number` };
    }
    case 'hash':
      return /^[a-f0-9]{64}$/i.test(text) ? { value: text.toLowerCase() } : { error: `${field.label} isn't valid` };
  }
  return { error: `${field.label} can't be read` };
}

// A record as stored now, in the same form a restored one would have, so the
// two can be compared field by field.
export function comparable(table: BackupTable, record: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const field of table.fields) {
    const raw = record?.[field.key];
    if (raw === null || raw === undefined || raw === '') { out[field.key] = null; continue; }
    const read = fromCell(field, field.type === 'bool' ? toCell(field, raw) : raw);
    out[field.key] = 'value' in read ? read.value : raw;
  }
  return out;
}

// The labels of the fields that differ.
export function differences(table: BackupTable, backup: Record<string, unknown>, current: Record<string, unknown>) {
  const now = comparable(table, current);
  return table.fields.filter((fl) => fl.key !== 'id' && JSON.stringify(backup[fl.key] ?? null) !== JSON.stringify(now[fl.key] ?? null)).map((fl) => fl.label);
}

// The sheet for one list: a header row, then one row per record.
export function sheetRows(table: BackupTable, records: Record<string, unknown>[]) {
  const header = [...table.fields.map((fl) => fl.label), ...(table.info || []).map((i) => i.label)];
  return [header, ...records.map((r) => [...table.fields.map((fl) => toCell(fl, r[fl.key])), ...(table.info || []).map((i) => String(r[i.key] ?? ''))])];
}

// One sheet back into records. Columns are found by their heading, so a
// column moved or added in Excel doesn't matter. Rows with a problem come back
// with what is wrong (row numbers as Excel shows them).
export function readSheet(table: BackupTable, rows: unknown[][]) {
  const header = (rows[0] || []).map((h) => String(h ?? '').trim().toLowerCase());
  const column = new Map(table.fields.map((fl) => [fl.key, header.findIndex((h) => h === fl.label.toLowerCase() || h === fl.key)]));
  const missing = table.fields.filter((fl) => fl.required && column.get(fl.key) === -1).map((fl) => fl.label);
  if (missing.length) return { records: [], problems: [{ row: 1, reason: `The ${table.sheet} sheet has no ${missing.join(', ')} column` }] };
  const records: Record<string, unknown>[] = [];
  const problems: { row: number; reason: string }[] = [];
  rows.slice(1, BACKUP_SHEET_LIMIT + 1).forEach((cells, i) => {
    if (!Array.isArray(cells) || cells.every((c) => !String(c ?? '').trim())) return;
    const record: Record<string, unknown> = {};
    const errors: string[] = [];
    for (const fl of table.fields) {
      const at = column.get(fl.key) ?? -1;
      if (at === -1) continue;
      const read = fromCell(fl, cells[at]);
      if ('error' in read) errors.push(read.error); else record[fl.key] = read.value;
    }
    if (errors.length) problems.push({ row: i + 2, reason: errors.join('; ') });
    else records.push(record);
  });
  if (rows.length - 1 > BACKUP_SHEET_LIMIT) problems.push({ row: BACKUP_SHEET_LIMIT + 2, reason: `Only the first ${BACKUP_SHEET_LIMIT} rows are read` });
  return { records, problems };
}
