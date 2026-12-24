import React from "react";
import { Download, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/admin/kit";
import { NATIVE_RELEASE, validNativeRelease } from "../../../base44/shared/nativeRelease.ts";

// Admin → Kiosk tablets → Tablet app: the tablet app file Admin approved
// (base44/shared/nativeRelease.ts), the same file a tablet installs when it
// is sent a native update. Download it to install over USB with Set up a
// device, or open this page on a tablet that isn't locked (a test tablet)
// and install it there. The app site serves it (cloudflare/worker.js).
const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;
export const tabletAppFileName = (r) => `McSween-Kiosk-${r.version_name}-build-${r.version_code}.apk`;

export default function TabletAppDownload({ release = NATIVE_RELEASE }) {
  const ok = validNativeRelease(release);
  return (
    <Panel
      title="Tablet app"
      icon={Smartphone}
      description={ok ? `McSween Kiosk ${release.version_name} (build ${release.version_code}) · ${mb(release.bytes)}` : "No tablet app is approved for download yet."}
      actions={ok && (
        <Button asChild>
          <a href={release.url} download={tabletAppFileName(release)} rel="noopener"><Download className="mr-1 h-4 w-4" aria-hidden="true" /> Download</a>
        </Button>
      )}
    >
      {ok && (
        <ul className="ml-5 list-disc space-y-1 text-body-sm text-muted-foreground">
          <li><b className="text-foreground">Bus tablets:</b> on the tablet's card, open <b>Tablet controls</b>, then <b>Check native update</b> and <b>Request native update</b>.</li>
          <li><b className="text-foreground">Over USB:</b> download it, then choose it under <b>Set up a device</b> below.</li>
          <li><b className="text-foreground">On a test tablet</b> that isn't locked: open this page on the tablet, tap <b>Download</b>, then open the file to install it.</li>
        </ul>
      )}
    </Panel>
  );
}
