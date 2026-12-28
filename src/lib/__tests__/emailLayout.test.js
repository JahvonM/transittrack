import { describe, expect, it } from "vitest";
import { dressEmail, emailHeadline, emailTone, providerRequest, textToHtml } from "../../../base44/shared/emailProviders.ts";

const NOW = Date.parse("2026-12-27T23:14:00Z");
const env = { get: (k) => (k === "RESEND_API_KEY" ? "re_test" : undefined) };
const resendBody = (body, subject = "McSween Transport: new account created") =>
  JSON.parse(providerRequest({ id: "resend" }, env, { to: "a@b.c", subject, body, fromName: "McSween Transport", fromEmail: "no-reply@mcsweenstransport.com" }).init.body);

describe("the McSween look for the app's alerts", () => {
  it("sets a plain-text alert in the branded page and keeps the text version", () => {
    const text = "A new account has completed sign-in.\n\nName: Keisha Thomas\nCreated: 2026-12-27T23:10:04.000Z\n\nOpen Admin → Users to review it.\n\n— McSween Transport";
    const sent = resendBody(text);
    expect(sent.text).toBe(text);
    expect(sent.html).toMatch(/^<!doctype html>/);
    expect(sent.html).toContain("signature-logo.png");
    expect(sent.html).toContain(">New account created</h1>");
    expect(sent.html).toContain("Keisha Thomas");
    expect(sent.html).toContain("Sun, 27 Dec 2026, 7:10 pm");
    expect(sent.html).toContain(">Open Admin</a>");
    expect(sent.html).not.toContain("— McSween Transport");
  });

  it("leaves a whole HTML page (sign-in codes, booking replies) exactly as written", () => {
    const page = "<!doctype html><html><body><p>Your code is 123456</p></body></html>";
    expect(resendBody(page, "Your code")).toEqual(expect.objectContaining({ html: page }));
    expect(resendBody(page, "Your code").text).toBeUndefined();
  });

  it("wraps a bare HTML piece and gives it a text version", () => {
    const { html, text } = dressEmail("Lost item from Keisha (PC-1)", "<p><strong>Keisha</strong> sent: Lost item.</p>", NOW);
    expect(html).toContain("<p><strong>Keisha</strong> sent: Lost item.</p>");
    expect(html).toContain("Sun 27 Dec, 7:14 pm");
    expect(text).toBe("Keisha sent: Lost item.");
  });

  it("turns bullets, section titles and quoted lines into their own blocks, escaping everything", () => {
    const html = textToHtml("TRIPS & PASSENGERS\n• 84 trips <b>booked</b>\n   – Kevin: 46 h\n\nReported error:\n    | <script>alert(1)</script>");
    expect(html).toContain(">Trips &amp; passengers</p>");
    expect(html).toContain("84 trips &lt;b&gt;booked&lt;/b&gt;");
    expect(html).toContain("Kevin: 46 h");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>");
  });

  it("makes only our own links clickable", () => {
    const html = textToHtml("Page: https://evil.example/login\nApp: https://app.mcsweenstransport.com/rides");
    expect(html).not.toContain('href="https://evil.example');
    expect(html).toContain("https://evil.example/login");
    expect(html).toContain('href="https://app.mcsweenstransport.com/rides"');
  });

  it("names the email under the logo and colours alerts red", () => {
    expect(emailHeadline("McSween Transport crash alert: x")).toBe("Crash alert: x");
    expect(emailHeadline("McSween Transport weekly report · 21–27 Dec")).toBe("Weekly report · 21–27 Dec");
    expect(emailTone("Maintenance Alert — 2 service(s) due")).toBe("alert");
    expect(emailTone("McSween Transport weekly report")).toBe("normal");
  });
});
