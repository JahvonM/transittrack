import { describe, it, expect } from "vitest";
import { strToU8, unzipSync, strFromU8, zipSync } from "fflate";
import { columnIndex, columnName, readXlsx, writeXlsx } from "../xlsx.js";

// The passenger backup's Excel files (src/lib/xlsx.js).
describe("Excel files", () => {
  it("names columns the way Excel does", () => {
    expect([0, 25, 26, 27, 51, 52, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
    for (const n of [0, 25, 26, 701, 702, 16383]) expect(columnIndex(columnName(n))).toBe(n);
  });

  it("writes sheets that read back exactly, card numbers and odd characters included", () => {
    const passengers = [
      ["ID", "Name", "Card number", "Note"],
      ["c1", "Renée O'Brien & Co <test>", "04A28B22", "line one\nline two"],
      ["c2", "Pat", "0042", " leading space"],
      ["c3", "", "", ""],
    ];
    const bytes = writeXlsx([{ name: "Passengers", rows: passengers }, { name: "Bus cards: all/[x]", rows: [["ID"], ["k1"]] }]);
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual([
      "[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml",
    ]);
    // Every cell is text, so Excel keeps 0042 and 04A28B22 as they are.
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain('t="inlineStr"');
    expect(sheet).not.toMatch(/<v>/);
    const back = readXlsx(bytes);
    expect(Object.keys(back)).toEqual(["Passengers", "Bus cards  all  x"]);
    expect(back.Passengers).toEqual([passengers[0], passengers[1], passengers[2], ["c3"]]);
  });

  it("reads a file Excel saved again: shared strings, numbers, true/false, gaps and rich text", () => {
    const xml = {
      "xl/workbook.xml": '<workbook xmlns:r="r"><sheets><sheet name="Bus cards" sheetId="3" r:id="rId7"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId7" Type="x" Target="/xl/worksheets/sheet9.xml"/></Relationships>',
      "xl/sharedStrings.xml": '<sst><si><t>ID</t></si><si><t>Card number</t></si><si><r><t>Pat </t></r><r><rPr><b/></rPr><t>Smith</t></r></si><si><t xml:space="preserve"> 04A2 &amp; x</t></si><si/></sst>',
      "xl/worksheets/sheet9.xml": '<worksheet><sheetData>'
        + '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row>'
        + '<row r="3"><c r="A3"><v>12.5</v></c><c r="C3" t="b"><v>1</v></c><c r="D3" t="s"><v>3</v></c><c r="E3" t="str"><f>A3*2</f><v>25</v></c></row>'
        + '<row r="4"/>'
        + '</sheetData></worksheet>',
    };
    const bytes = zipSync(Object.fromEntries(Object.entries(xml).map(([k, v]) => [k, strToU8(v)])));
    expect(readXlsx(bytes)).toEqual({ "Bus cards": [["ID", "Card number", "Pat Smith"], [], ["12.5", "", "TRUE", " 04A2 & x", "25"], []] });
  });

  it("says plainly when a file isn't an Excel file", () => {
    expect(() => readXlsx(strToU8("name,email\nPat,pat@example.com"))).toThrow("That isn't an Excel file (.xlsx).");
    expect(() => readXlsx(zipSync({ "hello.txt": strToU8("hi") }))).toThrow("That isn't an Excel file (.xlsx).");
  });
});
