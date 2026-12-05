import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_ORGANIZATION,
  DEFAULT_PAYSLIP_SETTINGS,
  normalizeOrganization,
  normalizePayslipSettings,
  peraForHalf,
  peraForPeriod,
  validateOrganization,
  validatePayslipSettings
} from "../utils/organizationSettings.js";

test("defaults fill in missing organization and payslip settings", () => {
  assert.deepEqual(normalizeOrganization(null), DEFAULT_ORGANIZATION);
  assert.deepEqual(normalizePayslipSettings(undefined), DEFAULT_PAYSLIP_SETTINGS);
  const org = normalizeOrganization({ name: "  Mindoro State University  ", emailDomain: "@MinSU.edu.ph" });
  assert.equal(org.name, "Mindoro State University");
  assert.equal(org.emailDomain, "minsu.edu.ph");
});

test("validation rejects bad values", () => {
  assert.deepEqual(validateOrganization({ name: "Town" }), []);
  assert.ok(validateOrganization({ name: "" }).length > 0);
  assert.ok(validateOrganization({ email: "not-an-email" }).length > 0);
  assert.ok(validateOrganization({ logoUrl: "https://evil.example/x.png" }).length > 0);
  assert.deepEqual(validateOrganization({ logoUrl: "/uploads/branding/logo-1.png" }), []);
  assert.ok(validatePayslipSettings({ pera: { monthlyAmount: -5 } }).length > 0);
  assert.ok(validatePayslipSettings({ pera: { categories: ["boss"] } }).length > 0);
  assert.deepEqual(validatePayslipSettings({ pera: { monthlyAmount: 2500, categories: ["regular", "cos"] } }), []);
});

test("PERA per period follows the amount and eligible categories", () => {
  const pera = { monthlyAmount: 2000, categories: ["regular"] };
  assert.equal(peraForPeriod(pera, "regular"), 1000);
  assert.equal(peraForPeriod(pera, "regular", 1), 2000);
  assert.equal(peraForPeriod(pera, "cos"), 0);
  assert.equal(peraForPeriod(pera, "job_order"), 0);
  assert.equal(peraForHalf(pera, "regular", 0), 2000);
  assert.equal(peraForHalf(pera, "regular", 1), 2000);
  assert.equal(peraForHalf(pera, "regular", 2), 0);
  assert.equal(peraForHalf(pera, "job_order", 1), 0);
  assert.equal(peraForPeriod({ monthlyAmount: 0, categories: ["regular"] }, "regular"), 0);
});
