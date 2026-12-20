import { describe, expect, it } from "vitest";
import { makePassJson } from "../../../tools/wallet/build-pass.mjs";
import { parseCodeQrPayload } from "../qr.js";

// The Apple Wallet pass starter (tools/wallet/build-pass.mjs). Its QR must be
// the same boarding code the tablets already scan from the Boarding pass.
const CODE = "0123456789abcdef".repeat(4);
const base = {
  passTypeIdentifier: "pass.com.mcsweenstransport.passenger",
  teamIdentifier: "ABCDE12345",
  passengerName: "Test Passenger",
  passengerId: "TEST-001",
  companyName: "Demo Bus",
  barcodeToken: CODE,
};

describe("Apple Wallet passenger pass", () => {
  it("is a generic pass, branded, with no NFC entry", () => {
    const pass = makePassJson(base);
    expect(pass.formatVersion).toBe(1);
    expect(pass.generic.primaryFields[0].value).toBe("Test Passenger");
    expect(pass.organizationName).toBe("McSween Transport");
    expect(pass.nfc).toBeUndefined();
    expect(pass.serialNumber).toBeTruthy();
    expect(pass.sharingProhibited).toBe(true);
  });

  it("puts the boarding code in the QR the way the tablets read it", () => {
    const [qr] = makePassJson(base).barcodes;
    expect(qr.format).toBe("PKBarcodeFormatQR");
    expect(qr.message).toBe(`tt-code:${CODE}`);
    expect(parseCodeQrPayload(qr.message)).toBe(CODE);
  });

  it("accepts the code with or without its tt-code: start", () => {
    expect(makePassJson({ ...base, barcodeToken: `tt-code:${CODE}` }).barcodes[0].message).toBe(`tt-code:${CODE}`);
  });

  it("refuses anything that is not a personal boarding code", () => {
    for (const barcodeToken of ["TEST-001", CODE.slice(1), `${CODE}0`, CODE.toUpperCase(), "z".repeat(64), `tt-code:tt-code:${CODE}`]) {
      expect(() => makePassJson({ ...base, barcodeToken })).toThrow(/boarding code/);
    }
    for (const barcodeToken of ["", undefined]) expect(() => makePassJson({ ...base, barcodeToken })).toThrow();
  });

  it("refuses a malformed Apple Team ID", () => {
    expect(() => makePassJson({ ...base, teamIdentifier: "123" })).toThrow(/Team ID/);
  });
});
