// Loading a hotel's month for its report (shared/hotelReport.ts works it
// out): used by staffSchedule (the page, Send) and hotelReports (the email on
// the 1st).

import { hotelMonth, monthRange } from './hotelReport.ts';
import { scheduleRows } from './staffScheduleData.ts';

// The records behind a hotel's month (shared/hotelReport.ts).
export async function monthReport(db: any, company: any, month: string) {
  const { from, to } = monthRange(month);
  const range = { $gte: from, $lt: to };
  const all = async (entity: string, query: any, sort: string) => {
    const out: any[] = [];
    for (let skip = 0; skip < 20000; skip += 1000) {
      const rows = await db[entity].filter(query, sort, 1000, skip).catch(() => []);
      out.push(...rows);
      if (rows.length < 1000) break;
    }
    return out.filter((r: any) => r.company_id === company.id);
  };
  // Shifts from a day before, so a ride early on the 1st finds its driver.
  const shiftRange = { $gte: new Date(Date.parse(from) - 86400_000).toISOString(), $lt: to };
  const [buses, rows, taps, exceptions, incidents, cases, driverShifts] = await Promise.all([
    db.Vehicle.filter({ company_id: company.id }, 'name', 500),
    scheduleRows(db, company.id),
    all('StaffCheckIn', { company_id: company.id, boarded_at: range }, 'boarded_at'),
    all('RideException', { company_id: company.id, at: range }, 'at'),
    all('Incident', { company_id: company.id, occurred_at: range }, 'occurred_at'),
    all('PassengerCase', { company_id: company.id, kind: 'feedback', created_date: { $gte: from, $lt: new Date(Date.parse(to) + 86400_000).toISOString() } }, 'created_date'),
    all('DriverShift', { company_id: company.id, started_at: shiftRange }, 'started_at'),
  ]);
  return hotelMonth({ month, buses: buses.filter((b: any) => b.company_id === company.id), shifts: rows.shifts, changes: rows.changes, taps, exceptions, incidents, cases, driverShifts });
}

// A hotel's monthly email setting, as the page shows it.
export const hotelReportSettings = (company: any) => ({
  email: typeof company?.report_email === 'string' ? company.report_email : '',
  auto: company?.report_auto === true,
  last_sent: typeof company?.report_sent_month === 'string' ? company.report_sent_month : '',
});
