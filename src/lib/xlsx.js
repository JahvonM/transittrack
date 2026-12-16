// A small Excel (.xlsx) writer and reader, for the passenger backup
// (src/lib/passengerBackup.js). An .xlsx file is a zip of XML files; fflate
// does the zip.
//
// Writing: every cell is text, so card numbers like 04A28B22 or 0042 keep
// their exact letters and leading zeros. The first row is bold and stays in
// view when scrolling.
// Reading: also files Excel or Numbers saved again (shared strings, numbers,
// true/false), so a backup that was opened and saved still restores.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_SHEET_XML = 60 * 1024 * 1024;

const escXml = (v) => String(v ?? "")
  // Characters XML can't hold at all.
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
  .replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[c]));

// Column number (0 = A) to letters, and back.
export function columnName(n) {
  let s = "";
  for (let x = n + 1; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}
export function columnIndex(letters) {
  let n = 0;
  for (const ch of String(letters).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

// Excel allows 31 characters and no : \ / ? * [ ] in a sheet name.
const sheetName = (name, i) => String(name || "").replace(/[:\\/?*[\]]/g, " ").trim().slice(0, 31).trim() || `Sheet${i + 1}`;

function sheetXml(rows, widths) {
  const body = rows.map((row, r) => {
    const cells = row.map((v, c) => {
      const text = String(v ?? "");
      if (!text) return "";
      const space = /^\s|\s$|\n/.test(text) ? ' xml:space="preserve"' : "";
      return `<c r="${columnName(c)}${r + 1}" t="inlineStr"${r === 0 ? ' s="1"' : ""}><is><t${space}>${escXml(text)}</t></is></c>`;
    }).join("");
    return `<row r="${r + 1}">${cells}</row>`;
  }).join("");
  const cols = widths?.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.max(6, Math.min(60, w))}" customWidth="1"/>`).join("")}</cols>` : "";
  const freeze = rows.length > 1 ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${freeze}${cols}<sheetData>${body}</sheetData></worksheet>`;
}

// sheets: [{ name, rows: [[header…], [cell…], …] }] -> the .xlsx file's bytes.
export function writeXlsx(sheets) {
  const list = sheets.map((s, i) => ({ name: sheetName(s.name, i), rows: s.rows || [] }));
  const files = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${list.map((s, i) => `<sheet name="${escXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${list.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  };
  list.forEach((s, i) => {
    const widths = (s.rows[0] || []).map((_, c) => Math.max(...s.rows.slice(0, 200).map((r) => String(r[c] ?? "").length)) + 2);
    files[`xl/worksheets/sheet${i + 1}.xml`] = sheetXml(s.rows, widths);
  });
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])), { level: 6 });
}

// ----- reading -----

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function unescXml(s) {
  return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e];
  });
}
const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? unescXml(m[1]) : null;
};
// The text of every <t>…</t> inside (rich text is several runs).
const textOf = (xml) => [...String(xml).matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g)].map((m) => unescXml(m[1] ?? "")).join("");

function cellValue(tag, inner, shared) {
  const type = attr(tag, "t");
  if (type === "inlineStr") return textOf(inner);
  const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
  if (v == null) return "";
  if (type === "s") return shared[Number(v)] ?? "";
  if (type === "b") return v === "1" ? "TRUE" : "FALSE";
  return unescXml(v); // numbers, formulas' results ("str"), errors
}

// The .xlsx file's bytes -> { sheet name: [[cell…], …] } (all text).
export function readXlsx(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data.length > MAX_FILE_BYTES) throw new Error("That file is too big for a backup.");
  let zip;
  try {
    zip = unzipSync(data, { filter: (f) => /^(xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml))$/i.test(f.name) && f.originalSize <= MAX_SHEET_XML });
  } catch {
    throw new Error("That isn't an Excel file (.xlsx).");
  }
  const text = (name) => {
    const key = Object.keys(zip).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? strFromU8(zip[key]) : null;
  };
  const workbook = text("xl/workbook.xml");
  if (!workbook) throw new Error("That isn't an Excel file (.xlsx).");
  const rels = text("xl/_rels/workbook.xml.rels") || "";
  const targets = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], "Id"), attr(m[0], "Target")]));
  const sharedXml = text("xl/sharedStrings.xml") || "";
  const shared = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => textOf(m[1] ?? ""));
  const out = {};
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], "name");
    const rid = attr(m[0], "r:id");
    let target = targets.get(rid) || "";
    target = target.replace(/^\/?xl\//, "").replace(/^\//, "");
    const xml = text(`xl/${target}`);
    if (!name || !xml) continue;
    const rows = [];
    for (const row of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g)) {
      const r = Number(attr(row[0], "r")) - 1;
      const index = Number.isInteger(r) && r >= 0 ? r : rows.length;
      const cells = [];
      let next = 0;
      for (const c of (row[2] || "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(`<c${c[1]}>`, "r");
        const col = ref ? columnIndex(/^[A-Z]+/i.exec(ref)?.[0] || "A") : next;
        cells[col] = cellValue(`<c${c[1]}>`, c[2] || "", shared);
        next = col + 1;
      }
      if (index > 200000) break;
      rows[index] = Array.from(cells, (v) => v ?? "");
    }
    out[name] = Array.from(rows, (r) => r ?? []);
  }
  return out;
}
