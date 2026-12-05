import test from "node:test";
import assert from "node:assert/strict";
import {
  applyBatchOverrides,
  batchRowFlags,
  buildSemiMonthlyInputs,
  buildPayslipInputs,
  currentSemiMonthlyPeriod,
  parsePayPeriod,
  payPeriod,
  toPeriodAmount,
  formatPeriodLabel,
  parseSemiMonthlyPeriod,
  sanitizeBatchOverrides,
  semiMonthlyPeriod,
  toSemiMonthlyAmount
} from "../utils/payrollBatch.js";
import { computeGovernmentDeductions, scaleDeductionBreakdown, DEFAULT_DEDUCTION_SETTINGS } from "../utils/governmentDeductions.js";
import { computeSalaryBreakdown } from "../controllers/accountingController.js";
import { PAYROLL_PREPARER_ROLES } from "../middleware/payrollPreparerOnly.js";
import payrollPreparerOnly from "../middleware/payrollPreparerOnly.js";

test("semi-monthly periods are the 1st–15th and the 16th–last day", () => {
  assert.deepEqual(
    { start: semiMonthlyPeriod(2026, 11, 1).start, end: semiMonthlyPeriod(2026, 11, 1).end },
    { start: "2026-11-01", end: "2026-11-15" }
  );
  assert.equal(semiMonthlyPeriod(2026, 11, 2).end, "2026-11-30");
  assert.equal(semiMonthlyPeriod(2026, 12, 2).end, "2026-12-31");
  assert.equal(semiMonthlyPeriod(2028, 2, 2).end, "2028-02-29");
  assert.equal(semiMonthlyPeriod(2026, 2, 2).end, "2026-02-28");
  assert.equal(semiMonthlyPeriod(2026, 13, 1), null);
  assert.equal(semiMonthlyPeriod(2026, 11, 3), null);
  assert.equal(semiMonthlyPeriod(2026, 11, 2).label, "Nov 16–30, 2026");
});

test("parseSemiMonthlyPeriod only accepts exact halves", () => {
  assert.equal(parseSemiMonthlyPeriod({ payPeriodStart: "2026-11-16", payPeriodEnd: "2026-11-30" }).half, 2);
  assert.equal(parseSemiMonthlyPeriod({ year: "2026", month: "11", half: "1" }).end, "2026-11-15");
  assert.equal(parseSemiMonthlyPeriod({ payPeriodStart: "2026-11-01", payPeriodEnd: "2026-11-30" }), null);
  assert.equal(semiMonthlyPeriod(2026, 11, 0), null);
  assert.equal(parseSemiMonthlyPeriod({ payPeriodStart: "2026-11-16", payPeriodEnd: "2026-11-29" }), null);
  assert.equal(parseSemiMonthlyPeriod({ payPeriodStart: "2026-11-02", payPeriodEnd: "2026-11-15" }), null);
  assert.equal(parseSemiMonthlyPeriod({}), null);
  assert.equal(currentSemiMonthlyPeriod(new Date("2026-12-03T00:00:00Z")).start, "2026-12-01");
  assert.equal(currentSemiMonthlyPeriod(new Date("2026-12-20T00:00:00Z")).end, "2026-12-31");
  assert.equal(formatPeriodLabel("2026-12-30", "2027-01-05"), "Dec 30, 2026 – Jan 5, 2027");
});

test("carried amounts are halved from monthly payslips and PERA comes from the setting", () => {
  assert.equal(toSemiMonthlyAmount(2000, "monthly"), 1000);
  assert.equal(toSemiMonthlyAmount(1000, "semi_monthly"), 1000);

  const fresh = buildSemiMonthlyInputs({ employeeCategory: "regular", defaults: null });
  assert.equal(fresh.pera, 1000);
  assert.equal(fresh.allowance, 0);

  const cos = buildSemiMonthlyInputs({ employeeCategory: "cos", defaults: null });
  assert.equal(cos.pera, 0);
  assert.equal(cos.allowance, 0);

  // Admin raised PERA to ₱3,000 and extended it to COS.
  const custom = { monthlyAmount: 3000, categories: ["regular", "cos"] };
  assert.equal(buildSemiMonthlyInputs({ employeeCategory: "regular", defaults: null, pera: custom }).pera, 1500);
  assert.equal(buildSemiMonthlyInputs({ employeeCategory: "cos", defaults: null, pera: custom }).pera, 1500);
  assert.equal(buildSemiMonthlyInputs({ employeeCategory: "job_order", defaults: null, pera: custom }).pera, 0);

  const fromMonthly = buildSemiMonthlyInputs({
    employeeCategory: "job_order",
    defaults: { employeeCategory: "job_order", payFrequency: "monthly", dailyRate: 550, allowance: 0, otherDeduction: 800 }
  });
  assert.equal(fromMonthly.dailyRate, 550);
  assert.equal(fromMonthly.otherDeduction, 400);

  // Older payslips kept PERA inside the allowance: only the rest carries over.
  const legacy = buildSemiMonthlyInputs({
    employeeCategory: "regular",
    defaults: { employeeCategory: "regular", payFrequency: "semi_monthly", allowance: 1500, pera: null, otherDeduction: 250 }
  });
  assert.equal(legacy.pera, 1000);
  assert.equal(legacy.allowance, 500);
  assert.equal(legacy.otherDeduction, 250);

  // Newer payslips store PERA separately: the allowance carries over as is.
  const current = buildSemiMonthlyInputs({
    employeeCategory: "regular",
    defaults: { employeeCategory: "regular", payFrequency: "semi_monthly", allowance: 500, pera: 1000 }
  });
  assert.equal(current.allowance, 500);
  assert.equal(current.pera, 1000);
});

test("PERA is paid in full with the first half, none on the second", () => {
  const first = buildSemiMonthlyInputs({ employeeCategory: "regular", defaults: null, half: 1 });
  const second = buildSemiMonthlyInputs({ employeeCategory: "regular", defaults: null, half: 2 });
  const month = buildPayslipInputs({ employeeCategory: "regular", defaults: null, frequency: "monthly", half: 0 });
  assert.equal(first.pera, 2000);
  assert.equal(second.pera, 0);
  assert.equal(month.pera, 2000);
  const custom = { monthlyAmount: 3000, categories: ["regular"] };
  assert.equal(buildSemiMonthlyInputs({ employeeCategory: "regular", defaults: null, pera: custom, half: 1 }).pera, 3000);
  assert.equal(buildSemiMonthlyInputs({ employeeCategory: "cos", defaults: null, pera: custom, half: 1 }).pera, 0);
  assert.equal(buildSemiMonthlyInputs({ employeeCategory: "job_order", defaults: null, half: 1 }).pera, 0);

  // Legacy payslips (PERA inside the allowance) still lose only their old
  // even PERA share from the carried allowance, whichever half it is.
  const legacy = { employeeCategory: "regular", payFrequency: "semi_monthly", allowance: 1500, pera: null };
  assert.equal(buildSemiMonthlyInputs({ employeeCategory: "regular", defaults: legacy, half: 1 }).allowance, 500);
  assert.equal(buildSemiMonthlyInputs({ employeeCategory: "regular", defaults: legacy, half: 2 }).allowance, 500);
});

test("sanitizeBatchOverrides keeps known, valid fields only", () => {
  const { overrides, errors } = sanitizeBatchOverrides({
    allowance: "1000.456", overtimeHours: 4, deductedDays: 2, remarks: "  LWOP  ", hacker: 1, netSalary: 99999, autoGovernmentDeductions: "true"
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(overrides, { allowance: 1000.46, overtimeHours: 4, deductedDays: 2, remarks: "LWOP", autoGovernmentDeductions: true });

  assert.equal(sanitizeBatchOverrides({ allowance: -1 }).errors.length, 1);
  assert.equal(sanitizeBatchOverrides({ deductedDays: 40 }).errors.length, 1);
  assert.equal(sanitizeBatchOverrides({ otherDeduction: "abc" }).errors.length, 1);
  assert.deepEqual(sanitizeBatchOverrides(null), { overrides: {}, errors: [] });
});

test("applyBatchOverrides maps days deducted / days paid by category", () => {
  const regular = applyBatchOverrides({ employeeCategory: "regular", unpaidLeaveDays: 1, inferredAbsentDays: 1 }, { deductedDays: 3, paidDays: 9 });
  assert.equal(regular.inferredAbsentDays, 3);
  assert.equal(regular.unpaidLeaveDays, 0);
  assert.equal(regular.payablePresentDays, undefined);

  const jo = applyBatchOverrides({ employeeCategory: "job_order", payablePresentDays: 11 }, { deductedDays: 3, paidDays: 9, dailyRate: 600 });
  assert.equal(jo.payablePresentDays, 9);
  assert.equal(jo.dailyRate, 600);
  assert.equal(jo.inferredAbsentDays, undefined);
});

test("batchRowFlags blocks duplicates and errors, warns about attendance gaps", () => {
  const period = semiMonthlyPeriod(2026, 12, 1);
  const flags = batchRowFlags({
    resolution: { leavePayroll: { pendingLeaveDays: 1, unresolvedAttendanceDays: 2 } },
    existingRecord: { payslipStatus: "released" },
    error: "",
    period,
    today: "2026-12-03",
    hasAccount: true
  });
  assert.deepEqual(flags.map((flag) => flag.code), ["exists", "pending_leave", "unresolved", "open_period"]);
  assert.equal(flags[0].level, "block");
  assert.ok(flags.slice(1).every((flag) => flag.level === "warn"));
  assert.deepEqual(batchRowFlags({ resolution: {}, period, today: "2026-12-20", hasAccount: true }), []);
  const zero = batchRowFlags({ resolution: {}, period, today: "2026-12-20", hasAccount: true, computation: { grossSalary: 0, overtimePay: 0 } });
  assert.deepEqual(zero.map((flag) => flag.code), ["zero_pay"]);
  assert.equal(zero[0].level, "warn");
});

test("scaleDeductionBreakdown splits contributions and tax evenly", () => {
  const month = computeGovernmentDeductions({
    employeeCategory: "regular", monthlyRate: 31705, basicEarned: 31705, allowance: 2000, settings: DEFAULT_DEDUCTION_SETTINGS
  });
  const half = scaleDeductionBreakdown(month, 0.5);
  assert.equal(half.gsis.employee, 1426.73);
  assert.equal(half.philhealth.employee, 396.32);
  assert.equal(half.pagibig.employee, 100);
  assert.equal(half.tax.withholding, Math.round(month.tax.withholding * 50) / 100);
  assert.equal(half.gsis.base, month.gsis.base);
  assert.equal(half.periodFraction, 0.5);
  assert.equal(month.gsis.employee, 2853.45, "the input is not mutated");
});

test("semi-monthly regular payslip pays half the monthly basic with split deductions", () => {
  const monthly = computeSalaryBreakdown({ employeeCategory: "regular", salaryGradeAmount: 31705, allowance: 2000 }, {}, DEFAULT_DEDUCTION_SETTINGS).computation;
  const half = computeSalaryBreakdown({
    employeeCategory: "regular", salaryGradeAmount: 31705, allowance: 1000, payFrequency: "semi_monthly",
    payPeriodStart: "2026-11-16", payPeriodEnd: "2026-11-30"
  }, {}, DEFAULT_DEDUCTION_SETTINGS).computation;

  assert.equal(half.payFrequency, "semi_monthly");
  assert.equal(half.basicSalary, 15852.5);
  assert.equal(half.gsisDeduction, 1426.73);
  assert.equal(half.philhealthDeduction, 396.32);
  assert.equal(half.pagibigDeduction, 100);
  assert.equal(half.taxDeduction, 526.95);
  assert.equal(half.netSalary, 14402.5);
  // Two halves come to the monthly payslip (within rounding).
  assert.ok(Math.abs(half.netSalary * 2 - monthly.netSalary) <= 0.05);
  assert.equal(monthly.payFrequency, "monthly");
});

test("semi-monthly regular absences are deducted at monthly ÷ 22 per day", () => {
  const half = computeSalaryBreakdown({
    employeeCategory: "regular", salaryGradeAmount: 22000, payFrequency: "semi_monthly",
    payrollLeaveApplied: true, inferredAbsentDays: 2, unpaidLeaveDays: 0
  }, {}, DEFAULT_DEDUCTION_SETTINGS).computation;
  assert.equal(half.basicSalary, 11000 - 2000);
  assert.equal(half.absenceDeduction, 2000);
});

test("semi-monthly COS pay is half the monthly rate prorated by payable days", () => {
  const half = computeSalaryBreakdown({
    employeeCategory: "cos", salaryGradeAmount: 17898, workingDays: 11, payFrequency: "semi_monthly",
    payrollLeaveApplied: true, inferredAbsentDays: 3, unpaidLeaveDays: 0
  }, {}, DEFAULT_DEDUCTION_SETTINGS).computation;
  assert.equal(half.basicSalary, 6508.36);
  // Default COS tax: 10% EWT + 3% percentage tax on the half's pay.
  assert.equal(half.taxDeduction, Math.round(6508.36 * 0.13 * 100) / 100);
});

test("job order semi-monthly pay is unchanged: daily rate × days paid", () => {
  const half = computeSalaryBreakdown({
    employeeCategory: "job_order", dailyRate: 550, presentDays: 11, payablePresentDays: 11, payrollLeaveApplied: true,
    payFrequency: "semi_monthly", payPeriodStart: "2026-11-16", payPeriodEnd: "2026-11-30"
  }, {}, DEFAULT_DEDUCTION_SETTINGS).computation;
  assert.equal(half.basicSalary, 6050);
});

test("batch payroll is open to admin, HR and accounting only", () => {
  assert.deepEqual(PAYROLL_PREPARER_ROLES, ["admin", "hr", "accounting"]);
  const run = (role) => {
    let status = 200;
    let nextCalled = false;
    const res = { status(code) { status = code; return this; }, json() { return this; } };
    payrollPreparerOnly({ user: role ? { role } : undefined }, res, () => { nextCalled = true; });
    return nextCalled ? 200 : status;
  };
  assert.equal(run("admin"), 200);
  assert.equal(run("hr"), 200);
  assert.equal(run("accounting"), 200);
  assert.equal(run("staff"), 403);
  assert.equal(run(undefined), 403);
});

test("the default pay period is the whole month, paid as one monthly payslip", () => {
  const november = payPeriod(2026, 11);
  assert.deepEqual(
    { start: november.start, end: november.end, half: november.half, frequency: november.frequency, share: november.share, label: november.label },
    { start: "2026-11-01", end: "2026-11-30", half: 0, frequency: "monthly", share: 1, label: "Nov 1–30, 2026" }
  );
  assert.equal(payPeriod(2028, 2, 0).end, "2028-02-29");
  assert.equal(payPeriod(2026, 11, 2).frequency, "semi_monthly");
  assert.equal(payPeriod(2026, 11, 5), null);
  assert.equal(parsePayPeriod({ payPeriodStart: "2026-11-01", payPeriodEnd: "2026-11-30" }).half, 0);
  assert.equal(parsePayPeriod({ payPeriodStart: "2026-11-01", payPeriodEnd: "2026-11-15" }).half, 1);
  assert.equal(parsePayPeriod({ payPeriodStart: "2026-11-01", payPeriodEnd: "2026-11-29" }), null);
  assert.equal(parsePayPeriod({ year: 2026, month: 12 }).end, "2026-12-31");
  assert.equal(parsePayPeriod({ year: 2026, month: 12, half: "1" }).end, "2026-12-15");
});

test("monthly payslips get the full PERA and monthly carried amounts", () => {
  assert.equal(toPeriodAmount(1000, "semi_monthly", "monthly"), 2000);
  assert.equal(toPeriodAmount(2000, "monthly", "monthly"), 2000);
  assert.equal(toPeriodAmount(2000, "monthly", "semi_monthly"), 1000);

  const fresh = buildPayslipInputs({ employeeCategory: "regular", defaults: null });
  assert.equal(fresh.pera, 2000);
  const custom = buildPayslipInputs({ employeeCategory: "regular", defaults: null, pera: { monthlyAmount: 2500, categories: ["regular"] } });
  assert.equal(custom.pera, 2500);
  assert.equal(buildPayslipInputs({ employeeCategory: "job_order", defaults: null }).pera, 0);

  // From a half-month payslip: allowance and loans are doubled for the month.
  const fromHalf = buildPayslipInputs({
    employeeCategory: "regular",
    defaults: { employeeCategory: "regular", payFrequency: "semi_monthly", allowance: 750, pera: 1000, otherDeduction: 500 }
  });
  assert.equal(fromHalf.allowance, 1500);
  assert.equal(fromHalf.otherDeduction, 1000);

  // A monthly regular payslip pays the full monthly basic (no split).
  const result = computeSalaryBreakdown({
    employeeCategory: "regular",
    payFrequency: "monthly",
    salaryGradeAmount: 30000,
    pera: 2000,
    allowance: 0,
    payPeriodStart: "2026-11-01",
    payPeriodEnd: "2026-11-30"
  }, {}, DEFAULT_DEDUCTION_SETTINGS);
  assert.equal(result.computation.basicSalary, 30000);
  assert.equal(result.computation.grossSalary, 32000);
});

test("an existing half-month payslip blocks paying the whole month", () => {
  const flags = batchRowFlags({
    resolution: { leavePayroll: {}, payrollData: {} },
    existingRecord: { payslipStatus: "released", payPeriodStart: "2026-11-01", payPeriodEnd: "2026-11-15" },
    period: payPeriod(2026, 11),
    hasAccount: true,
    computation: { netSalary: 1 }
  });
  const exists = flags.find((flag) => flag.code === "exists");
  assert.equal(exists.level, "block");
  assert.match(exists.message, /Nov 1–15, 2026 already covers part of this period/);
});
