import { it, expect } from "vitest";
import { load, mock, request, digest } from "../../../security-tests/helpers.js";

// Every code or card check rebuilds the bus's passenger list, and each
// passenger who joined with the company code needs the company's code to be
// verified. Read once per company per request: read once per passenger, 47
// passengers made every boarding code check take 3-5 seconds (2 Dec 2026),
// and it would grow with every passenger.
it("reads the company once, not once per passenger, when building the boarding list", async () => {
  const sdk = mock("admin");
  const code = digest(sdk.tables.Company.find(c => c.id === "a").access_code);
  for (let i = 0; i < 50; i++) {
    sdk.tables.User.push({ id: "p" + i, role: "passenger", email: `p${i}@test.invalid`, full_name: "Passenger " + i });
    sdk.tables.CompanyMembership.push({ id: "m" + i, user_id: "p" + i, company_id: "a", scope: "passenger", active: true, code_hash: code, joined_at: "2026-11-01T00:00:00Z" });
  }
  const handler = load("kioskCheckIn", sdk).default;
  const response = await handler(request({ device_id: "tablet", action: "offline_directory" }));
  expect(response.status).toBe(200);
  expect(sdk.reads.filter(r => r.name === "Company" && r.method === "get").length).toBeLessThanOrEqual(1);
});
