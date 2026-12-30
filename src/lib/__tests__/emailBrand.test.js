import { describe, it, expect } from "vitest";
import ts from "typescript";
import { inlineShared, mock } from "../../../security-tests/helpers.js";

function mod() {
  const source = inlineShared("import { welcomeEmail, hotelReportEmail, sendAccountEmail } from '../../shared/accountEmails.ts';\nimport { emailBrandOf, brandEmail, emailBrandFor, DEFAULT_BRAND } from '../../shared/emailBrand.ts';")
    + "\nexport { welcomeEmail, hotelReportEmail, sendAccountEmail, emailBrandOf, brandEmail, emailBrandFor, DEFAULT_BRAND };";
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Function("exports", js)(exports);
  return exports;
}
const M = mod();
const acme = { id: "op-acme", name: "Acme <b>Buses</b>", logo_url: "https://acme.test/logo.png", accent_color: "#118844", email_footer: "Call 473 000 1111" };

describe("emails in the operator's look", () => {
  it("leaves McSween's emails exactly as they are", () => {
    const email = M.welcomeEmail({ name: "Ann", role: "passenger" });
    expect(M.brandEmail(email, M.emailBrandOf(null))).toBe(email);
    expect(M.brandEmail(email, M.emailBrandOf({ is_default: true, name: "McSween Transport" }))).toBe(email);
  });
  it("puts another operator's name, logo, colour and footer in", () => {
    const email = M.welcomeEmail({ name: "Ann", role: "passenger" });
    const out = M.brandEmail(email, M.emailBrandOf(acme));
    expect(out.subject).toBe("Welcome to Acme Buses");
    expect(out.body).not.toMatch(/McSween|Mc Sween|mcsweenstransport\.com\/email/);
    expect(out.body).toContain('src="https://acme.test/logo.png"');
    expect(out.body).toContain("background:#118844");
    expect(out.body).not.toContain("#eab12c");
    expect(out.body).toContain("Acme Buses. Call 473 000 1111");
    expect(out.body).not.toContain("<b>");
  });
  it("uses the name when there is no logo, and keeps the gold for a bad colour", () => {
    const out = M.brandEmail(M.welcomeEmail({ name: "Ann" }), M.emailBrandOf({ name: "Island Rides", logo_url: "javascript:alert(1)", accent_color: "red" }));
    expect(out.body).toContain(">Island Rides</p>");
    expect(out.body).not.toContain("javascript:");
    expect(out.body).toContain("background:#eab12c");
  });
  it("adds McSween's footer line when it has one", () => {
    const out = M.brandEmail(M.welcomeEmail({ name: "Ann" }), M.emailBrandOf({ is_default: true, email_footer: "Office 473 444 0000" }));
    expect(out.body).toContain("Mc Sween's Transport and Reside Co., Grenada. Office 473 444 0000");
    expect(out.subject).toBe("Welcome to McSween Transport");
  });
  it("finds the operator from the hotel, or from the person's account, and sends with its name", async () => {
    const sdk = mock("admin");
    sdk.tables.TransportOperator = [acme];
    sdk.tables.Company = [{ id: "hotel", name: "Spice Bay", operator_id: "op-acme" }];
    sdk.tables.User.push({ id: "u-pat", email: "pat@test.invalid", role: "staff", company_id: "hotel" });
    expect((await M.emailBrandFor(sdk, { companyId: "hotel" })).name).toBe("Acme Buses");
    expect((await M.emailBrandFor(sdk, { email: "pat@test.invalid" })).name).toBe("Acme Buses");
    expect(await M.emailBrandFor(sdk, { email: "nobody@test.invalid" })).toBe(M.DEFAULT_BRAND);
    const sent = [];
    sdk.asServiceRole.integrations = { Core: { SendEmail: async (m) => { sent.push(m); } } };
    sdk.tables.NotificationSetting = []; sdk.tables.NotificationLog = [];
    await M.sendAccountEmail(sdk, "welcome", "pat@test.invalid", M.welcomeEmail({ name: "Pat" }));
    expect(sent[0]).toMatchObject({ from_name: "Acme Buses", subject: "Welcome to Acme Buses" });
  });
});
