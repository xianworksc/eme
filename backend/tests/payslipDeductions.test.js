import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DEDUCTION_TYPES,
  allocateStandingDeductions,
  isDeductionActive,
  normalizeDeductionTypes,
  sanitizeStandingDeduction,
  sumDeductionItems,
  validateDeductionTypes
} from "../utils/payslipDeductions.js";
import { buildPayslipInputs, sanitizeBatchOverrides, batchRowFlags } from "../utils/payrollBatch.js";
import { normalizePayslipSettings, validatePayslipSettings } from "../utils/organizationSettings.js";

const loan = (id, typeId, monthlyAmount, extra = {}) => ({ id, typeId, monthlyAmount, startMonth: "2026-01", endMonth: null, ...extra });

test("the built-in deduction types are the loan lines of the official payslip", () => {
  const types = normalizeDeductionTypes(undefined);
  assert.equal(types.length, DEFAULT_DEDUCTION_TYPES.length);
  assert.equal(types.filter((type) => type.group === "gsis").length, 11);
  assert.equal(types.filter((type) => type.group === "hdmf").length, 4);
  assert.ok(types.every((type) => type.active && type.builtIn));
  assert.equal(types.find((type) => type.id === "lbp_salary_loan").label, "Land Bank of the Philippines Salary Loan");
});

test("admins can rename, hide and add deduction types; built-ins cannot be removed", () => {
  const types = normalizeDeductionTypes([
    { id: "cooperative", label: "Bongabong Employees Cooperative", group: "gsis", active: true },
    { id: "gsis_ebike", active: false },
    { id: "custom_dbp", label: "DBP Salary Loan", group: "other" },
    { id: "BAD ID", label: "x" }
  ]);
  const coop = types.find((type) => type.id === "cooperative");
  assert.equal(coop.label, "Bongabong Employees Cooperative");
  assert.equal(coop.group, "other", "a built-in keeps its group");
  assert.equal(types.find((type) => type.id === "gsis_ebike").active, false);
  assert.equal(types.find((type) => type.id === "custom_dbp").builtIn, false);
  assert.ok(!types.some((type) => type.id === "bad id"));
  assert.equal(types.length, DEFAULT_DEDUCTION_TYPES.length + 1);
  assert.deepEqual(validateDeductionTypes([{ id: "custom_x", label: "" }]), ["Deduction type 1 needs a name."]);
  assert.match(validateDeductionTypes([{ id: "a_b", label: "A" }, { id: "a_b", label: "B" }])[0], /used twice/);
});

test("payslip settings carry the deduction types and the ₱5,000 minimum net pay", () => {
  const settings = normalizePayslipSettings({});
  assert.equal(settings.minimumNetPay, 5000);
  assert.equal(settings.deductionTypes.length, DEFAULT_DEDUCTION_TYPES.length);
  assert.equal(normalizePayslipSettings({ minimumNetPay: 0 }).minimumNetPay, 0);
  assert.deepEqual(validatePayslipSettings({ minimumNetPay: -1 }), ["Minimum net take-home pay must be between 0 and 100,000."]);
});

test("a standing deduction applies from its start month to its end month", () => {
  const deduction = loan(1, "gsis_mpl", 1000, { startMonth: "2026-03", endMonth: "2026-11" });
  assert.equal(isDeductionActive(deduction, "2026-02-01"), false);
  assert.equal(isDeductionActive(deduction, "2026-03-16"), true);
  assert.equal(isDeductionActive(deduction, "2026-11-01"), true);
  assert.equal(isDeductionActive(deduction, "2026-12-01"), false);
  assert.equal(isDeductionActive({ ...deduction, endMonth: null }, "2030-01-01"), true);
  assert.equal(isDeductionActive({ ...deduction, active: false }, "2026-05-01"), false);
});

test("GSIS and Pag-IBIG loans come first, then others in the order incurred, never below ₱5,000", () => {
  const deductions = [
    loan(1, "cooperative", 3000, { dateIncurred: "2025-01-10" }),
    loan(2, "lbp_salary_loan", 2000, { dateIncurred: "2024-06-01" }),
    loan(3, "gsis_mpl", 4000, { dateIncurred: "2026-02-01" }),
    loan(4, "hdmf_mpl", 1500, { dateIncurred: "2026-03-01" })
  ];
  const result = allocateStandingDeductions({ deductions, periodStart: "2026-11-01", share: 1, netBeforeLoans: 15000, minimumNetPay: 5000 });
  // 15,000 − 4,000 (GSIS) − 1,500 (Pag-IBIG) = 9,500; LBP (older) 2,000 → 7,500;
  // the cooperative's 3,000 would leave 4,500 < 5,000, so it is not taken (no splitting).
  assert.deepEqual(result.items.map((item) => item.typeId), ["gsis_mpl", "hdmf_mpl", "lbp_salary_loan"]);
  assert.equal(result.total, 7500);
  assert.deepEqual(result.undeducted.map((item) => item.typeId), ["cooperative"]);
  assert.match(result.undeducted[0].reason, /below ₱5,000\.00/);
});

test("a later, smaller loan is still taken after a larger one is skipped", () => {
  const result = allocateStandingDeductions({
    deductions: [loan(1, "lbp_salary_loan", 4000, { dateIncurred: "2025-01-01" }), loan(2, "cooperative", 500, { dateIncurred: "2025-06-01" })],
    periodStart: "2026-11-01",
    netBeforeLoans: 8000
  });
  assert.deepEqual(result.items.map((item) => item.deductionId), [2]);
  assert.deepEqual(result.undeducted.map((item) => item.deductionId), [1]);
});

test("half-month payslips take half of each amortization with half of the floor", () => {
  const result = allocateStandingDeductions({
    deductions: [loan(1, "gsis_consolidated", 3000), loan(2, "cooperative", 1000)],
    periodStart: "2026-11-16",
    share: 0.5,
    netBeforeLoans: 4500,
    minimumNetPay: 5000
  });
  assert.deepEqual(result.items.map((item) => item.amount), [1500, 500]);
  const tight = allocateStandingDeductions({ deductions: [loan(2, "cooperative", 1000)], periodStart: "2026-11-16", share: 0.5, netBeforeLoans: 2900 });
  assert.equal(tight.items.length, 0, "2,900 − 500 = 2,400 is below the half-month floor of 2,500");
});

test("reviewer overrides are taken as entered; 0 leaves the loan out", () => {
  const deductions = [loan(1, "gsis_mpl", 2000), loan(2, "cooperative", 1000)];
  const result = allocateStandingDeductions({ deductions, periodStart: "2026-11-01", netBeforeLoans: 6000, overrides: { 1: 1200, 2: 0 } });
  assert.deepEqual(result.items.map((item) => [item.deductionId, item.amount, item.edited]), [[1, 1200, true]]);
  assert.match(result.undeducted[0].reason, /reviewer/);
  assert.deepEqual(sanitizeBatchOverrides({ item_7: "250.5", item_x: 1 }).overrides, { items: { 7: 250.5 } });
  assert.equal(sanitizeBatchOverrides({ item_7: -1 }).errors.length, 1);
});

test("a zero minimum net pay takes every loan", () => {
  const result = allocateStandingDeductions({ deductions: [loan(1, "gsis_mpl", 9000)], periodStart: "2026-11-01", netBeforeLoans: 9000, minimumNetPay: 0 });
  assert.equal(result.total, 9000);
});

test("standing deduction form validation", () => {
  const ok = sanitizeStandingDeduction({ typeId: "gsis_mpl", monthlyAmount: "1234.567", startMonth: "2026-01", endMonth: "2027-12", reference: " MPL-001 " });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.value.monthlyAmount, 1234.57);
  assert.equal(ok.value.dateIncurred, "2026-01-01");
  assert.equal(ok.value.reference, "MPL-001");
  const bad = sanitizeStandingDeduction({ typeId: "nope", monthlyAmount: 0, startMonth: "2026-13", endMonth: "2025-01" });
  assert.equal(bad.errors.length, 3);
  assert.match(sanitizeStandingDeduction({ typeId: "gsis_mpl", monthlyAmount: 5, startMonth: "2026-05", endMonth: "2026-04" }).errors[0], /before the start/);
});

test("loans on the last payslip are not carried as one-time other deductions", () => {
  const inputs = buildPayslipInputs({
    employeeCategory: "regular",
    defaults: {
      employeeCategory: "regular",
      payFrequency: "monthly",
      pera: 2000,
      otherDeduction: 3500,
      deductionItems: [{ deductionId: 1, amount: 3000 }]
    }
  });
  assert.equal(inputs.otherDeduction, 500);
  assert.equal(sumDeductionItems(JSON.stringify([{ amount: 1.1 }, { amount: 2.2 }])), 3.3);
});

test("skipped loans and a net pay below the minimum are flagged for the reviewer", () => {
  const flags = batchRowFlags({
    resolution: { leavePayroll: {}, payrollData: {} },
    hasAccount: true,
    computation: { grossSalary: 10000, netSalary: 4800 },
    undeducted: [{ label: "MCCCEC or PCCEC", reason: "Not deducted: net pay would fall below ₱5,000.00." }],
    minimumNetPay: 5000
  });
  assert.deepEqual(flags.map((flag) => flag.code), ["undeducted", "below_minimum_net"]);
  assert.match(flags[0].message, /MCCCEC/);
});
