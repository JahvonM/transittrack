import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const INDEX = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
const CODE = INDEX.match(/<script id="https-redirect">([\s\S]*?)<\/script>/)[1];

// Runs the page's own snippet against a made-up address.
const visit = (url) => {
  const u = new URL(url);
  let went = null;
  new Function("location", CODE)({ protocol: u.protocol, hostname: u.hostname, host: u.host, pathname: u.pathname, search: u.search, hash: u.hash, replace: (to) => { went = to; } });
  return went;
};

describe("http to https", () => {
  it("sends our own site's plain http visitors to the same page on https", () => {
    expect(visit("http://app.mcsweenstransport.com/tv-remote?x=1#a")).toBe("https://app.mcsweenstransport.com/tv-remote?x=1#a");
    expect(visit("http://mcsweenstransport.com/")).toBe("https://mcsweenstransport.com/");
  });
  it("leaves https, local testing and other sites alone", () => {
    expect(visit("https://app.mcsweenstransport.com/tv-remote")).toBeNull();
    expect(visit("http://localhost:4173/")).toBeNull();
    expect(visit("http://evilmcsweenstransport.com/")).toBeNull();
    expect(visit("http://mcsweenstransport.com.evil.example/")).toBeNull();
  });
  it("runs before anything else on the page (right after the character set)", () => {
    expect(INDEX.indexOf('id="https-redirect"')).toBeLessThan(INDEX.indexOf("<link"));
  });
});
