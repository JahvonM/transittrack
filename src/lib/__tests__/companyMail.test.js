import { describe, expect, it } from "vitest";
import { COMPANY_MAIL_URL, openCompanyMail } from "@/lib/companyMail";

describe("company mail", () => {
  it("opens OpenInbox on top of the app on a phone", async () => {
    const opened = [];
    await openCompanyMail({ native: true, openInApp: async (u) => opened.push(["app", u]), openTab: (u) => opened.push(["tab", u]) });
    expect(opened).toEqual([["app", COMPANY_MAIL_URL]]);
  });

  it("opens it in a new tab on a computer", async () => {
    const opened = [];
    await openCompanyMail({ native: false, openInApp: async (u) => opened.push(["app", u]), openTab: (u) => opened.push(["tab", u]) });
    expect(opened).toEqual([["tab", COMPANY_MAIL_URL]]);
  });

  it("is the secure company address", () => {
    expect(COMPANY_MAIL_URL).toBe("https://mail.mcsweenstransport.com/");
  });
});
