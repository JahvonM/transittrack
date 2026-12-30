// Custom fields: an operator adds its own questions to jobs (Trip) and
// passengers (directory Contact), such as "Room number", "Child seat" or
// "Cost centre". The fields are kept on TransportOperator.custom_fields; each
// record keeps its answers in custom_values, by field id.

export const CUSTOM_FIELD_TYPES = ['text', 'number', 'yes_no', 'list'] as const;
export const CUSTOM_FIELD_TYPE_LABELS = { text: 'Text', number: 'Number', yes_no: 'Yes or no', list: 'Pick from a list' };
export const CUSTOM_FIELD_PLACES = ['job', 'passenger'] as const;
export const CUSTOM_FIELDS_PER_PLACE = 20;
const CF_ID = /^[a-z0-9_]{1,40}$/;
const cfPlain = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const cfSlug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || 'field';

// The fields as saved: a label, a known type and place, list options for a
// list, unique ids (kept when the field already had one, so answers stay).
export function cleanCustomFields(input: any) {
  const list = Array.isArray(input) ? input : [];
  const out: { id: string; label: string; type: string; place: string; required: boolean; options: string[] }[] = [];
  const ids = new Set<string>();
  const counts: Record<string, number> = {};
  for (const f of list.slice(0, 100)) {
    const label = cfPlain(f?.label, 60);
    const type = (CUSTOM_FIELD_TYPES as readonly string[]).includes(f?.type) ? f.type : '';
    const place = (CUSTOM_FIELD_PLACES as readonly string[]).includes(f?.place) ? f.place : '';
    if (!label || !type || !place) continue;
    if ((counts[place] = (counts[place] || 0) + 1) > CUSTOM_FIELDS_PER_PLACE) continue;
    const options = type === 'list'
      ? [...new Set((Array.isArray(f.options) ? f.options : []).map((o: unknown) => cfPlain(o, 40)).filter(Boolean))].slice(0, 20) as string[]
      : [];
    if (type === 'list' && !options.length) continue;
    let id = typeof f.id === 'string' && CF_ID.test(f.id) && !ids.has(f.id) ? f.id : '';
    if (!id) { const base = cfSlug(label); id = base; for (let n = 2; ids.has(id); n++) id = `${base}_${n}`; }
    ids.add(id);
    out.push({ id, label, type, place, required: f.required === true, options });
  }
  return out;
}

export const fieldsFor = (fields: any, place: string) => cleanCustomFields(fields).filter((f) => f.place === place);

// One answer, cleaned for its field; undefined when it isn't a usable answer.
function cfValue(field: any, value: any) {
  if (value === null || value === undefined || value === '') return undefined;
  if (field.type === 'text') { const t = cfPlain(value, 500); return t || undefined; }
  if (field.type === 'number') { const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '')); return Number.isFinite(n) ? n : undefined; }
  if (field.type === 'yes_no') return value === true || value === 'yes' ? true : value === false || value === 'no' ? false : undefined;
  if (field.type === 'list') return field.options.includes(value) ? value : undefined;
  return undefined;
}

// A record's answers for this place's fields, ready to save. Answers to
// fields that were removed are kept, so putting a field back brings them back.
export function cleanCustomValues(fields: any, place: string, values: any, previous: any = {}) {
  const out: Record<string, string | number | boolean> = {};
  const known = fieldsFor(fields, place);
  const knownIds = new Set(known.map((f) => f.id));
  if (previous && typeof previous === 'object') for (const [k, v] of Object.entries(previous)) if (!knownIds.has(k) && CF_ID.test(k) && validStoredValue(v)) out[k] = v as any;
  for (const f of known) { const v = cfValue(f, values?.[f.id]); if (v !== undefined) out[f.id] = v; }
  return out;
}

// The required fields this record hasn't answered.
export function missingRequired(fields: any, place: string, values: any) {
  return fieldsFor(fields, place).filter((f) => f.required && cfValue(f, values?.[f.id]) === undefined).map((f) => f.label);
}

export function customValueText(field: any, value: any) {
  if (value === null || value === undefined || value === '') return '';
  if (field.type === 'yes_no') return value === true ? 'Yes' : value === false ? 'No' : '';
  return String(value);
}

// The shape every stored answer has, whatever the field (entityAccess checks
// this on every write, without needing the operator's fields).
export function validStoredValue(v: any) {
  return typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 500);
}
export function validStoredValues(values: any) {
  if (values === null) return true;
  if (!values || typeof values !== 'object' || Array.isArray(values)) return false;
  const entries = Object.entries(values);
  return entries.length <= 100 && entries.every(([k, v]) => CF_ID.test(k) && validStoredValue(v));
}
