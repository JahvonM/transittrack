import React, { useRef, useState } from "react";
import { AlertTriangle, Download, FileSpreadsheet, Loader2, LogIn, Upload } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { errorData } from "@/lib/requestError";
import { readXlsx, writeXlsx } from "@/lib/xlsx";
import { confirmAction } from "@/components/ConfirmHost";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { BACKUP_TABLES, sheetRows } from "../../../../base44/shared/passengerBackup.ts";

// Admin -> Passengers -> Backup: an Excel file with every passenger and bus
// card (full card numbers), and putting one back. The passengerBackup
// function decides everything; this panel only makes and reads the file.

const call = async (body) => (await base44.functions.invoke("passengerBackup", body)).data;
const today = () => new Date().toISOString().slice(0, 10);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function download(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// The "Read me" sheet at the front of the file.
function readMe(user, data) {
  const counts = data.counts || {};
  return [
    ["McSween Transport passenger backup"],
    [`Made ${new Date(data.exported_at || Date.now()).toLocaleString()} by ${user?.full_name || user?.email || "an administrator"}`],
    [`${plural(counts.Contact || 0, "passenger")}, ${plural(counts.NfcCard || 0, "bus card")}, ${plural(counts.CardHolder || 0, "other card holder")}, ${plural(counts.CompanyMembership || 0, "app passenger")}`],
    [""],
    ["Keep this file safe: on your computer or a USB stick, not in WhatsApp or email. The card numbers in it are enough to copy a bus card."],
    ["To put it back: Admin → Passengers → Backup → Restore from a backup. You see what would change first; nothing is deleted."],
    ["Don't change the ID columns: they keep each card with its holder."],
  ];
}

function SignInAgain({ message }) {
  const { logout } = useAuth();
  return (
    <div role="alert" className="rounded-xl bg-warning/10 p-3 text-body-sm">
      <p className="flex gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />{message}</p>
      <Button size="sm" variant="outline" className="mt-2" onClick={() => logout(true)}><LogIn className="h-4 w-4" /> Sign out and sign in again</Button>
    </div>
  );
}

function PlanRow({ t, plan }) {
  const p = plan?.[t.entity];
  if (!p?.in_file) return <li className="py-2 text-muted-foreground"><span className="font-semibold text-foreground">{t.sheet}:</span> not in this file</li>;
  return (
    <li className="py-2">
      <p><span className="font-semibold">{t.sheet}:</span> {plural(p.add, "to add", "to add")} · {p.changed} different now · {p.same} the same</p>
      {p.changed_list?.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-muted-foreground" aria-label={`${t.sheet} different now`}>
          {p.changed_list.slice(0, 8).map((c, i) => <li key={i}>{c.name}: {c.fields.join(", ")}</li>)}
          {p.changed > 8 && <li>and {p.changed - 8} more</li>}
        </ul>
      )}
      {p.problem_count > 0 && (
        <ul className="mt-1 list-disc pl-5 text-destructive" aria-label={`${t.sheet} not put back`}>
          {p.problems.slice(0, 8).map((x, i) => <li key={i}>{x.row ? `Row ${x.row}: ` : ""}{x.reason}</li>)}
          {p.problem_count > 8 && <li>and {p.problem_count - 8} more</li>}
        </ul>
      )}
      {p.note_count > 0 && (
        <ul className="mt-1 list-disc pl-5 text-muted-foreground" aria-label={`${t.sheet} notes`}>
          {p.notes.slice(0, 5).map((n, i) => <li key={i}>{n}</li>)}
          {p.note_count > 5 && <li>and {p.note_count - 5} more</li>}
        </ul>
      )}
    </li>
  );
}

export default function BackupPanel({ onRestored }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const input = useRef(null);
  const [busy, setBusy] = useState("");
  const [signIn, setSignIn] = useState("");
  const [file, setFile] = useState(null); // { name, sheets, plan }
  const [includeChanged, setIncludeChanged] = useState(false);

  const failed = (e, title) => {
    const data = errorData(e);
    if (data.code === "sign_in_again") { setSignIn(data.error); return; }
    toast({ title, description: data.error || e?.message || "Try again.", variant: "destructive" });
  };

  const makeBackup = async () => {
    setBusy("download");
    setSignIn("");
    try {
      const data = await call({ action: "export" });
      const bytes = writeXlsx([
        { name: "Read me", rows: readMe(user, data) },
        ...BACKUP_TABLES.map((t) => ({ name: t.sheet, rows: sheetRows(t, data.tables?.[t.entity] || []) })),
      ]);
      download(bytes, `McSween passenger backup ${today()}.xlsx`);
      toast({ title: "Backup downloaded", description: "Keep it somewhere safe: it has the full card numbers." });
    } catch (e) {
      failed(e, "Couldn't make the backup");
    } finally {
      setBusy("");
    }
  };

  const chooseFile = async (event) => {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (!chosen) return;
    setBusy("read");
    setSignIn("");
    setFile(null);
    setIncludeChanged(false);
    try {
      if (chosen.size > 20 * 1024 * 1024) throw new Error("That file is too big for a backup.");
      const sheets = readXlsx(new Uint8Array(await chosen.arrayBuffer()));
      const { plan } = await call({ action: "preview", sheets });
      setFile({ name: chosen.name, sheets, plan });
    } catch (e) {
      failed(e, "Couldn't read that file");
    } finally {
      setBusy("");
    }
  };

  const restore = async () => {
    const plan = file?.plan || {};
    const adds = Object.values(plan).reduce((n, p) => n + (p.add || 0), 0);
    const changes = includeChanged ? Object.values(plan).reduce((n, p) => n + (p.changed || 0), 0) : 0;
    if (!(await confirmAction({
      title: "Restore from this backup?",
      description: `${plural(adds, "record")} will be added${changes ? ` and ${plural(changes, "record")} put back as in the file` : ""}. Nothing is deleted.`,
      confirmLabel: "Restore",
    }))) return;
    setBusy("restore");
    try {
      const res = await call({ action: "restore", sheets: file.sheets, include_changed: includeChanged });
      const sum = (k) => Object.values(res.done || {}).reduce((n, d) => n + (d[k] || 0), 0);
      toast({
        title: "Restored",
        description: `${plural(sum("added"), "record")} added${sum("updated") ? `, ${sum("updated")} put back as they were` : ""}${sum("failed") ? `, ${sum("failed")} couldn't be saved` : ""}. Boarding tablets pick up restored cards when they next refresh their card list.`,
      });
      setFile(null);
      onRestored?.();
    } catch (e) {
      failed(e, "Couldn't restore");
    } finally {
      setBusy("");
    }
  };

  const plan = file?.plan;
  const adds = plan ? Object.values(plan).reduce((n, p) => n + (p.add || 0), 0) : 0;
  const changed = plan ? Object.values(plan).reduce((n, p) => n + (p.changed || 0), 0) : 0;

  return (
    <div className="space-y-6">
      {signIn && <SignInAgain message={signIn} />}
      <section aria-labelledby="backup-download" className="rounded-2xl border bg-card p-4">
        <h3 id="backup-download" className="flex items-center gap-2 text-body font-semibold"><Download className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> Download a backup</h3>
        <p className="mt-1 text-body-sm text-muted-foreground">
          An Excel file with every passenger, every bus card with its <strong className="text-foreground">full card number</strong>, other card holders, and which company and bus each app passenger is on.
          Keep it on your computer or a USB stick, not in WhatsApp or email: the card numbers are enough to copy a card. Every download is recorded in Change history.
        </p>
        <Button className="mt-3" onClick={makeBackup} disabled={!!busy}>
          {busy === "download" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />}
          {busy === "download" ? "Making the backup…" : "Download backup"}
        </Button>
      </section>

      <section aria-labelledby="backup-restore" className="rounded-2xl border bg-card p-4">
        <h3 id="backup-restore" className="flex items-center gap-2 text-body font-semibold"><Upload className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> Restore from a backup</h3>
        <p className="mt-1 text-body-sm text-muted-foreground">Choose a backup file. You see what it would change before anything is saved. It only adds what's missing and, if you tick it, puts back details that changed. Nothing is deleted.</p>
        <input ref={input} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" aria-label="Backup file" onChange={chooseFile} />
        <Button variant="outline" className="mt-3" onClick={() => input.current?.click()} disabled={!!busy}>
          {busy === "read" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
          {busy === "read" ? "Reading the file…" : "Choose a backup file"}
        </Button>

        {file && (
          <div className="mt-4 rounded-xl bg-secondary/60 p-3 text-body-sm" role="region" aria-label="What the restore would do">
            <p className="font-semibold">{file.name}</p>
            <ul className="divide-y divide-border">{BACKUP_TABLES.map((t) => <PlanRow key={t.entity} t={t} plan={plan} />)}</ul>
            {changed > 0 && (
              <label className="mt-2 flex items-start gap-2">
                <Checkbox checked={includeChanged} onCheckedChange={(v) => setIncludeChanged(v === true)} className="mt-0.5" />
                <span>Also put back {changed === 1 ? "the 1 record that is" : `the ${changed} records that are`} different now, as they were in the file</span>
              </label>
            )}
            <Button className="mt-3" onClick={restore} disabled={!!busy || (adds === 0 && !(includeChanged && changed > 0))}>
              {busy === "restore" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {adds === 0 && !(includeChanged && changed > 0) ? "Nothing to restore" : busy === "restore" ? "Restoring…" : "Restore"}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
