// Driver expenses: a driver pays for fuel, a toll or parking, photographs the
// receipt in the driver phone app, and the office approves or declines it
// (driverPhone add_expense; driverRequests expenses / decide_expense).

export const EXPENSE_KINDS = [
  { id: 'fuel', label: 'Fuel' },
  { id: 'toll', label: 'Toll' },
  { id: 'parking', label: 'Parking' },
  { id: 'repair', label: 'Small repair' },
  { id: 'cleaning', label: 'Cleaning' },
  { id: 'other', label: 'Something else' },
];
const EXPENSE_IDS = new Set(EXPENSE_KINDS.map((k) => k.id));
export const EXPENSE_CURRENCIES = ['XCD', 'USD'];
export const EXPENSE_MAX = 5000;
const exPlain = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001F\u007F<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// What the driver sent, checked. -> { expense } or { error }.
export function cleanExpense(body: any, today: string) {
  const kind = EXPENSE_IDS.has(body?.kind) ? body.kind : '';
  if (!kind) return { error: 'Choose what it was for' };
  const amount = Math.round(Number(body?.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) return { error: 'Type the amount' };
  if (amount > EXPENSE_MAX) return { error: `Amounts over ${EXPENSE_MAX} go to the office directly` };
  const currency = EXPENSE_CURRENCIES.includes(body?.currency) ? body.currency : 'XCD';
  const spentOn = typeof body?.spent_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.spent_on) ? body.spent_on : today;
  if (spentOn > today) return { error: 'That date is in the future' };
  const note = exPlain(body?.note, 300);
  if (kind === 'other' && !note) return { error: 'Say what it was for' };
  return { expense: { kind, amount, currency, spent_on: spentOn, note } };
}

export const expenseLabel = (kind: string) => EXPENSE_KINDS.find((k) => k.id === kind)?.label || 'Expense';

export const expenseSummary = (r: any) => ({
  id: r.id, company_id: r.company_id || '', company_name: exPlain(r.company_name, 120), driver_id: r.driver_id || '', driver_name: exPlain(r.driver_name, 120),
  vehicle_name: exPlain(r.vehicle_name, 80), kind: r.kind, amount: r.amount, currency: r.currency || 'XCD', spent_on: r.spent_on || '',
  note: exPlain(r.note, 300), has_receipt: !!r.receipt_uri, status: r.status || 'pending', decided_by_name: exPlain(r.decided_by_name, 120),
  decided_at: r.decided_at || null, decision_note: exPlain(r.decision_note, 300), created_date: r.created_date || null,
});
