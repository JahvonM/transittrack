import React, { useCallback, useEffect, useState } from "react";
import { Activity, ExternalLink, RefreshCw, Users } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { EmptyState, Kpi, KpiRow, PageIntro, Panel, StatusChip } from "@/components/admin/kit";
import BusLoader from "@/components/BusLoader";

const TONE = { ok: "success", watch: "warning", problem: "danger", unknown: "neutral" };
const WORD = { ok: "Working", watch: "Worth a look", problem: "Problem", unknown: "Unknown" };
const ROLE = { admin: "Admins", mechanic: "Mechanics", staff: "Staff", company: "Company managers", driver: "Drivers", passenger: "Passengers", user: "Passengers", none: "No role yet" };

// What the services the app relies on are doing, and how many people use it. Counts only: no names or emails.
export default function PlatformHealth() {
  const [data, setData] = useState(null), [failed, setFailed] = useState(false), [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setFailed(false); setBusy(true);
    try { const r = await base44.functions.invoke("platformHealth", {}); if (r.data?.error) throw new Error(r.data.error); setData(r.data); }
    catch { setFailed(true); } finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 120000); return () => clearInterval(t); }, [load]);

  if (failed && !data) return <EmptyState icon={Activity} title="Couldn't check the services" action={<Button onClick={load}><RefreshCw className="h-4 w-4" /> Try again</Button>}>Check the connection and try again.</EmptyState>;
  if (!data) return <BusLoader className="py-12" />;
  const rows = [...data.own, ...data.services];
  const worst = rows.some((r) => r.level === "problem") ? "problem" : rows.some((r) => r.level === "watch") ? "watch" : "ok";
  const u = data.users;
  return (
    <div className="space-y-4">
      <PageIntro>Whether the services behind the app are up, from their own public status pages and a quick test of your website and database. Checked again every two minutes.</PageIntro>
      <div className="flex flex-wrap items-center gap-3">
        <StatusChip tone={TONE[worst]}>{worst === "ok" ? "Everything working" : worst === "watch" ? "Worth a look" : "A service has a problem"}</StatusChip>
        <span className="text-body-sm text-muted-foreground">Checked {new Date(data.generated_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
        <Button variant="outline" size="sm" disabled={busy} onClick={load}><RefreshCw className="h-4 w-4" /> Check now</Button>
      </div>
      <Panel title="Services">
        <ul className="divide-y divide-border">
          {rows.map((r) => (
            <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-body-sm">
              <div className="min-w-0 flex-1"><p className="font-semibold">{r.name}</p><p className="text-caption text-muted-foreground">{r.text}</p></div>
              <StatusChip tone={TONE[r.level]}>{WORD[r.level]}</StatusChip>
              {r.page && <a href={r.page} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-primary hover:underline" aria-label={`Open ${r.name} status page`}><ExternalLink className="h-4 w-4" aria-hidden="true" />Status page</a>}
            </li>
          ))}
        </ul>
      </Panel>
      {u ? (<>
        <KpiRow>
          <Kpi icon={Users} label="People with accounts" value={u.total} detail={`${u.disabled} switched off`} />
          <Kpi icon={Users} label="New this week" value={u.new_7d} detail={`${u.new_30d} in 30 days`} />
          <Kpi icon={Users} label="Main admins" value={u.main_admins} tone={u.main_admins === 0 ? "danger" : undefined} detail="Can open this page" />
        </KpiRow>
        <Panel title="Accounts by role">
          <ul className="divide-y divide-border">{Object.entries(u.by_role).sort((a, b) => b[1] - a[1]).map(([role, n]) => (
            <li key={role} className="flex items-center justify-between px-4 py-2 text-body-sm"><span>{ROLE[role] || role}</span><span className="font-semibold tabular-nums">{n}</span></li>))}</ul>
        </Panel>
      </>) : <p className="text-body-sm text-muted-foreground">The account counts couldn't be read just now.</p>}
      <p className="text-caption text-muted-foreground">Download counts and exact bills from each provider need a read-only key from that provider; those come next, through the secure form.</p>
    </div>
  );
}
