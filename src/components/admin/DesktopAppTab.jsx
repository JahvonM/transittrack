import React, { useCallback, useEffect, useState } from "react";
import { Download, ExternalLink, Monitor, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { PageIntro, Panel } from "@/components/admin/kit";
import BusLoader from "@/components/BusLoader";
import { RELEASES_PAGE, fetchDesktopRelease, newerVersion } from "@/lib/desktopRelease";

// Admin → Operations → Desktop app: download McSween Transport Desktop for a
// Windows PC from inside TransitTrack. In the desktop app itself it shows the
// installed version and opens its Updates window, where new versions download
// and install.

const desktopUpdates = () => (typeof window !== "undefined" ? window.transittrackDesktop?.updates || null : null);
const mb = (bytes) => `${Math.round((bytes || 0) / 1048576)} MB`;
const day = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : "";
};

export default function DesktopAppTab() {
  const { toast } = useToast();
  const [updates] = useState(desktopUpdates);
  const [release, setRelease] = useState(undefined); // undefined: loading · null: none published
  const [error, setError] = useState("");
  const [installed, setInstalled] = useState(null);

  const load = useCallback(() => {
    setRelease(undefined);
    setError("");
    fetchDesktopRelease()
      .then(setRelease)
      .catch((e) => { setRelease(null); setError(e?.message || "the download service didn't answer."); });
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    if (!updates?.info) return;
    updates.info().then((info) => setInstalled(info?.current || null)).catch(() => {});
  }, [updates]);

  const openUpdates = () => updates.open().catch(() => toast({ title: "Couldn't open Updates", description: "Use Help → Check for updates in the desktop app.", variant: "destructive" }));
  const behind = installed && release && newerVersion(release.version, installed);

  return (
    <div className="space-y-6">
      <PageIntro>McSween Transport Desktop puts Admin and Mechanic on a Windows PC, with the USB card reader, tablet setup and office displays. Sign in with the same account.</PageIntro>

      {updates && (
        <Panel title="This PC" icon={Monitor} description={installed ? `McSween Transport Desktop ${installed} is installed here.` : "You're using McSween Transport Desktop."}>
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-[14rem] flex-1 text-body-sm text-muted-foreground" role="status">
              {behind ? `Version ${release.version} is available. Open Updates to download and install it here.`
                : installed && release && !behind ? "This is the newest version."
                : "Updates download and install from the Updates window."}
            </p>
            <Button onClick={openUpdates}><RefreshCw className="h-4 w-4" /> Open updates</Button>
          </div>
        </Panel>
      )}

      <Panel title="Download for Windows" icon={Download} description="For Windows 10 and 11 (64-bit). Installs for the person signed in to the PC.">
        <div className="space-y-4">
          {release === undefined ? (
            <BusLoader className="py-6" />
          ) : release ? (
            <>
              <dl className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border bg-muted/40 px-3 py-2"><dt className="text-caption text-muted-foreground">Newest version</dt><dd className="mt-0.5 font-mono text-body font-semibold">{release.version}</dd></div>
                <div className="rounded-xl border bg-muted/40 px-3 py-2"><dt className="text-caption text-muted-foreground">Published</dt><dd className="mt-0.5 text-body font-semibold">{day(release.publishedAt) || "—"}</dd></div>
                <div className="rounded-xl border bg-muted/40 px-3 py-2"><dt className="text-caption text-muted-foreground">Size</dt><dd className="mt-0.5 text-body font-semibold">{mb(release.size)}</dd></div>
              </dl>
              <div className="flex flex-wrap gap-2">
                <Button asChild><a href={release.url} download={release.name} rel="noopener"><Download className="h-4 w-4" /> Download for Windows</a></Button>
                {updates && <Button variant="outline" onClick={openUpdates}><RefreshCw className="h-4 w-4" /> Update this PC instead</Button>}
              </div>
              <ol className="ml-4 list-decimal space-y-1 text-body-sm text-muted-foreground">
                <li>Open the downloaded <span className="font-mono text-foreground">{release.name}</span>.</li>
                <li>Windows may say the publisher is unknown, because the installer isn't signed yet: choose <b>More info → Run anyway</b>.</li>
                <li>Sign in with your TransitTrack email and password, or with Google or Apple through your web browser.</li>
              </ol>
              {release.sha256 && (
                <p className="flex items-start gap-2 text-caption text-muted-foreground">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>SHA-256 fingerprint: <span className="break-all font-mono">{release.sha256}</span>. The desktop app checks its own updates against it.</span>
                </p>
              )}
            </>
          ) : (
            <div className="space-y-2" role="status">
              <p className="text-body-sm">{error ? `Couldn't check for the newest version: ${error}` : "No desktop version has been published yet."}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={load}><RefreshCw className="h-4 w-4" /> Try again</Button>
                <Button variant="ghost" asChild><a href={RELEASES_PAGE} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /> All releases on GitHub</a></Button>
              </div>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}
