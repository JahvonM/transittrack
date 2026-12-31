import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, Camera, Loader2, Receipt, X } from "lucide-react";
import PullToRefresh from "@/components/PullToRefresh";
import { ChoiceSelect } from "@/components/ui/choice-picker";
import { cn } from "@/lib/utils";
import { shrinkPhoto } from "@/lib/driverPhone";
import { EXPENSE_CURRENCIES, EXPENSE_KINDS, expenseLabel } from "../../../base44/shared/driverExpenses.ts";

const STATUS = {
  pending: { text: "Waiting for the office", tone: "text-muted-foreground" },
  approved: { text: "Approved", tone: "text-success" },
  declined: { text: "Declined", tone: "text-danger" },
  cancelled: { text: "Cancelled", tone: "text-muted-foreground" },
};
const todayIso = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const nice = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }) : "");

/** Money a driver spent for the job (fuel, tolls, parking…), with the receipt. The office approves it. */
export default function Expenses({ load, onCreate, onCancel, onBack }) {
  const [data, setData] = useState(null);
  const [kind, setKind] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("XCD");
  const [spentOn, setSpentOn] = useState(todayIso());
  const [note, setNote] = useState("");
  const [receipt, setReceipt] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const picker = useRef(null);

  const refresh = async () => setData(await load());
  useEffect(() => { refresh().catch(() => setData({ expenses: [] })); }, []);

  const addReceipt = async (file) => {
    setPreparing(true); setError("");
    try { setReceipt(await shrinkPhoto(file)); }
    catch (e) { setError(e.message || "That photo couldn't be added."); }
    finally { setPreparing(false); if (picker.current) picker.current.value = ""; }
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!kind) { setError("Choose what it was for."); return; }
    if (!(Number(amount) > 0)) { setError("Type the amount."); return; }
    setBusy(true); setError("");
    try {
      await onCreate({ kind, amount: Number(amount), currency, spent_on: spentOn, note: note.trim(), receipt: receipt ? { data_base64: receipt.data_base64, mime_type: receipt.mime_type } : undefined });
      setKind(""); setAmount(""); setNote(""); setReceipt(null); setSpentOn(todayIso()); setSent(true);
      await refresh();
    } catch (err) {
      setError(err.message || "Not sent. Your details are still here. Try again.");
    } finally { setBusy(false); }
  };
  const cancel = async (id) => {
    try { await onCancel(id); await refresh(); } catch (err) { setError(err.message || "Couldn't cancel. Try again."); }
  };

  const field = "min-h-[48px] w-full rounded-xl border border-input bg-background px-3 text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <div className="flex flex-col gap-4">
      <button type="button" onClick={onBack} className="flex min-h-[44px] items-center gap-2 self-start font-semibold text-muted-foreground">
        <ArrowLeft className="h-5 w-5" aria-hidden="true" /> Me
      </button>
      <h1 className="text-headline">Expenses</h1>

      <form onSubmit={submit} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4" aria-label="New expense">
        <label className="block">
          <span className="mb-1 block font-semibold">What for</span>
          <ChoiceSelect aria-label="What for" value={kind} onChange={(e) => { setKind(e.target.value); setSent(false); }} className={field}>
            <option value="">Choose</option>
            {EXPENSE_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </ChoiceSelect>
        </label>
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <label className="block">
            <span className="mb-1 block font-semibold">Amount</span>
            <input type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={field} />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold">Currency</span>
            <ChoiceSelect aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)} className={field}>
              {EXPENSE_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </ChoiceSelect>
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block font-semibold">Day</span>
          <input type="date" max={todayIso()} value={spentOn} onChange={(e) => setSpentOn(e.target.value)} className={field} />
        </label>
        <label className="block">
          <span className="mb-1 block font-semibold">Note {kind !== "other" && <span className="font-normal text-muted-foreground">(optional)</span>}</span>
          <textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Diesel at Grand Anse, 40 litres"
            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <div>
          <p className="mb-2 font-semibold">Receipt photo <span className="font-normal text-muted-foreground">(only the office can see it)</span></p>
          {receipt ? (
            <div className="relative h-28 w-28 overflow-hidden rounded-xl border border-border">
              <img src={receipt.preview} alt="Receipt" className="h-full w-full object-cover" />
              <button type="button" onClick={() => setReceipt(null)} aria-label="Remove receipt photo" className="absolute right-1 top-1 grid h-8 w-8 place-items-center rounded-full bg-background/90">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <label className="grid h-28 w-28 cursor-pointer place-items-center rounded-xl border border-dashed border-border text-center text-body-sm font-semibold hover:bg-accent">
              {preparing ? <Loader2 className="h-6 w-6 animate-spin" aria-label="Adding photo" /> : <span className="flex flex-col items-center gap-1"><Camera className="h-6 w-6" aria-hidden="true" /> Add receipt</span>}
              <input ref={picker} type="file" accept="image/*" capture="environment" className="sr-only" disabled={preparing} aria-label="Receipt photo"
                onChange={(e) => e.target.files?.[0] && addReceipt(e.target.files[0])} />
            </label>
          )}
        </div>
        {error && <p role="alert" className="text-body-sm text-danger">{error}</p>}
        {sent && !error && <p role="status" className="text-body-sm font-semibold text-success">Sent. You'll get a notification when the office answers.</p>}
        <button type="submit" disabled={busy || preparing} className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-primary font-bold text-primary-foreground disabled:opacity-60">
          {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />} Send expense
        </button>
      </form>

      <PullToRefresh onRefresh={refresh}><section aria-label="Your expenses" className="rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-2 text-title-sm font-bold">Your expenses</h2>
        {!data ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading expenses" />
          : data.expenses.length === 0 ? <p className="text-muted-foreground">None yet.</p>
          : (
            <ul className="divide-y divide-border">
              {data.expenses.map((x) => (
                <li key={x.id} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <Receipt className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{expenseLabel(x.kind)} · {x.currency} {Number(x.amount).toFixed(2)}</p>
                    <p className="text-body-sm text-muted-foreground">{[nice(x.spent_on), x.note, !x.has_receipt && "no receipt"].filter(Boolean).join(" · ")}</p>
                    <p className={cn("text-body-sm font-medium", STATUS[x.status]?.tone)}>{STATUS[x.status]?.text || x.status}{x.decision_note ? `: ${x.decision_note}` : ""}</p>
                  </div>
                  {x.status === "pending" && (
                    <button type="button" onClick={() => cancel(x.id)} className="min-h-[40px] shrink-0 rounded-xl border border-border px-3 text-body-sm font-semibold hover:bg-accent">Cancel</button>
                  )}
                </li>
              ))}
            </ul>
          )}
      </section></PullToRefresh>
    </div>
  );
}
