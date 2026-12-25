import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { previousMonth } from '../../shared/hotelReport.ts';
import { monthReport } from '../../shared/hotelReportData.ts';
import { hotelReportEmail, sendAccountEmail } from '../../shared/accountEmails.ts';
import { scheduleToday } from '../../shared/staffSchedule.ts';

// The monthly hotel reports (Staff schedule → Monthly report → Send every
// month). Runs every day from the scheduler (pg_cron, and Base44's "Monthly
// hotel reports" workflow); each hotel that asked for it gets last month's
// report once, on the first run of the month (a missed day catches up the
// next). An admin can run it by hand.
//
// Each run sends at most MAX_PER_RUN reports; the rest go on the next run.

const MAX_PER_RUN = 40;

export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const me = await base44.auth.me().catch(() => null);
    if (!me || me.role !== 'admin') return Response.json({ error: 'Administrators and the scheduler only' }, { status: 401 });
    const db = base44.asServiceRole.entities;
    const month = previousMonth(scheduleToday());
    const due = (await db.Company.filter({ report_auto: true }, 'name', 1000).catch(() => []))
      .filter((c: any) => c.report_auto === true && c.report_email && c.report_sent_month !== month);
    const results: any[] = [];
    for (const company of due.slice(0, MAX_PER_RUN)) {
      try {
        const report = await monthReport(db, company, month);
        const sent = await sendAccountEmail(base44, 'hotel_report', company.report_email, hotelReportEmail({ hotel: company.name || '', report }), { companyId: company.id });
        // Switched off in Admin → Notifications counts as done for the month.
        if (sent.sent || sent.skipped) await db.Company.update(company.id, { report_sent_month: month });
        results.push({ company_id: company.id, sent: !!sent.sent, skipped: !!sent.skipped });
        if (sent.sent) await db.AuditLog.create({ action: 'create', entity: 'Company', record_id: company.id, page: 'hotelReports', actor_email: '', actor_name: me.full_name || 'Scheduler', actor_role: me.role, summary: `Emailed ${company.name || 'the company'}'s ${month} transport report` }).catch(() => {});
      } catch {
        results.push({ company_id: company.id, sent: false, failed: true });
      }
    }
    return Response.json({ ok: true, month, due: due.length, results });
  } catch {
    return Response.json({ error: 'Could not send the monthly reports' }, { status: 500 });
  }
}
