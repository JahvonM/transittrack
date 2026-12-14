// For the simulator test only (.github/workflows/passenger-app.yml): turns a
// copy of the built site into screens that open but never start the app, so
// they never say they're ready. The phone app must drop them by itself and
// go back to the screens before.
//
//   node tools/passenger-app/broken-screens.mjs <copy of dist>
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { LIST_FILE, buildScreensList } from "./screens-list.mjs";

export const BROKEN_VERSION = "index-BROKEN01";

const dir = process.argv[2];
if (!dir) {
  console.error("Usage: node tools/passenger-app/broken-screens.mjs <copy of dist>");
  process.exit(2);
}

// The app's own script is gone; the page only says it opened.
writeFileSync(join(dir, "index.html"), `<!doctype html>
<html><head><meta charset="utf-8"><title>Broken on purpose</title></head>
<body style="background:#fff"><p>Broken on purpose</p>
<script>console.info("[screens-test] C opened (broken on purpose)");</script>
</body></html>
`);
const list = buildScreensList(dir, { minAppBuild: 1, version: BROKEN_VERSION });
writeFileSync(join(dir, LIST_FILE), JSON.stringify(list));
console.log(`Broken screens ${list.version}: ${list.files.length} files.`);
