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
  const [buses, rows, taps, exceptions, incidents] = await Promise.all([
    db.Vehicle.filter({ company_id: company.id }, 'name', 500),
    scheduleRows(db, company.id),
    all('StaffCheckIn', { company_id: company.id, boarded_at: range }, 'boarded_at'),
    all('RideException', { company_id: company.id, at: range }, 'at'),
    all('Incident', { company_id: company.id, occurred_at: range }, 'occurred_at'),
  ]);
  return hotelMonth({ month, buses: buses.filter((b: any) => b.company_id === company.id), shifts: rows.shifts, changes: rows.changes, taps, exceptions, incidents });
}

// A hotel's monthly email setting, as the page shows it.
export const hotelReportSettings = (company: any) => ({
  email: typeof company?.report_email === 'string' ? company.report_email : '',
  auto: company?.report_auto === true,
  last_sent: typeof company?.report_sent_month === 'string' ? company.report_sent_month : '',
});
