import React, { useEffect, useState } from "react";
import { Check, Receipt, X } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { withRateLimitRetry } from "@/lib/scopedEntities";
import { errorData } from "@/lib/requestError";
import { exportToCSV } from "@/lib/exporters";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusChip } from "@/components/admin/kit";
import { useToast } from "@/components/ui/use-toast";
import { expenseLabel } from "../../../base44/shared/driverExpenses.ts";

// Drivers' expenses from the driver phone app (fuel, tolls, parking…), with
// the receipt photo. Server: driverRequests expenses / decide_expense.
const call = async (body) => (await withRateLimitRetry(() => base44.functions.invoke("driverRequests", body), { attempts: 3 })).data;
const nice = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) : "");
const money = (x) => `${x.currency} ${Number(x.amount).toFixed(2)}`;

export default function DriverExpensesPanel() {
  const { toast } = useToast();
  const [rows, setRows] = useState(null);
  const [notes, setNotes] = useState({});
  const [busy, setBusy] = useState("");
  const [showDone, setShowDone] = useState(false);

  const load = () => call({ action: "expenses" }).then((d) => setRows(d.expenses || [])).catch(() => setRows([]));
  useEffect(() => { load(); }, []);

  const decide = async (x, decision) => {
    setBusy(x.id);
    try {
      await call({ action: "decide_expense", expense_id: x.id, decision, note: notes[x.id] || "" });
      toast({ title: decision === "approved" ? "Expense approved" : "Expense declined", description: `${x.driver_name} will get a notification on their phone.` });
      await load();
    } catch (e) {
      toast({ title: "Couldn't save that", description: errorData(e).error || e.message, variant: "destructive" });
    } finally { setBusy(""); }
  };
  const openReceipt = async (x) => {
    const tab = window.open("", "_blank");
    try {
      const { url } = await call({ action: "expense_receipt", expense_id: x.id });
      if (tab) tab.location.href = url; else window.location.assign(url);
    } catch (e) {
      tab?.close();
      toast({ title: "Couldn't open the receipt", description: errorData(e).error || e.message, variant: "destructive" });
    }
  };
  const exportApproved = () => exportToCSV(`driver-expenses-${new Date().toISOString().slice(0, 10)}`, [
    { key: "spent_on", label: "Day" }, { key: "driver_name", label: "Driver" }, { key: "company_name", label: "Company" }, { key: "vehicle_name", label: "Bus" },
    { key: "kind_label", label: "For" }, { key: "amount", label: "Amount" }, { key: "currency", label: "Currency" }, { key: "note", label: "Note" },
    { key: "status", label: "Status" }, { key: "decided_by_name", label: "Answered by" },
  ], rows.filter((x) => x.status !== "cancelled").map((x) => ({ ...x, kind_label: expenseLabel(x.kind) })));

  if (!rows || rows.length === 0) return null;
  const pending = rows.filter((x) => x.status === "pending");
  const done = rows.filter((x) => x.status !== "pending").slice(0, 20);
  const totals = pending.reduce((t, x) => ({ ...t, [x.currency]: (t[x.currency] || 0) + Number(x.amount) }), {});

  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-labelledby="driver-expenses-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="driver-expenses-title" className="text-title-sm font-bold">Driver expenses</h2>
        <div className="flex items-center gap-2">
          {pending.length > 0 && <StatusChip tone="warning">{pending.length} waiting · {Object.entries(totals).map(([c, v]) => `${c} ${v.toFixed(2)}`).join(", ")}</StatusChip>}
          <Button size="sm" variant="outline" onClick={exportApproved}>Excel</Button>
        </div>
      </div>
      {pending.length === 0 && <p className="text-body-sm text-muted-foreground">Nothing waiting.</p>}
      <ul className="divide-y divide-border">
        {pending.map((x) => (
          <li key={x.id} className="flex flex-col gap-2 py-3 first:pt-0 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 font-semibold"><Receipt className="h-4 w-4 shrink-0" aria-hidden="true" />{x.driver_name}: {expenseLabel(x.kind)} · {money(x)}</p>
              <p className="text-body-sm text-muted-foreground">{[nice(x.spent_on), x.vehicle_name, x.note && `"${x.note}"`].filter(Boolean).join(" · ")}</p>
            </div>
            {x.has_receipt ? <Button size="sm" variant="ghost" onClick={() => openReceipt(x)}>See receipt</Button> : <span className="text-body-sm text-warning">No receipt</span>}
            <Input aria-label={`Reply to ${x.driver_name} (optional)`} placeholder="Reply (optional)" className="sm:w-44" value={notes[x.id] || ""}
              onChange={(e) => setNotes((n) => ({ ...n, [x.id]: e.target.value }))} maxLength={300} />
            <div className="flex gap-2">
              <Button size="sm" onClick={() => decide(x, "approved")} disabled={busy === x.id}><Check className="h-4 w-4" /> Approve</Button>
              <Button size="sm" variant="outline" onClick={() => decide(x, "declined")} disabled={busy === x.id}><X className="h-4 w-4" /> Decline</Button>
            </div>
          </li>
        ))}
      </ul>
      {done.length > 0 && (
        <>
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
            {showDone ? "Hide answered" : `Show answered (${done.length})`}
          </Button>
          {showDone && (
            <ul className="mt-1 divide-y divide-border text-body-sm">
              {done.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0 truncate">{nice(x.spent_on)} · {x.driver_name}: {expenseLabel(x.kind)} {money(x)}</span>
                  <span className="flex shrink-0 items-center gap-2">
                    {x.has_receipt && <Button size="sm" variant="ghost" onClick={() => openReceipt(x)}>Receipt</Button>}
                    <StatusChip status={x.status} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
