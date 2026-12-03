import test from "node:test";
import assert from "node:assert/strict";
import {
  computeGovernmentDeductions,
  gsisContribution,
  monthlyWithholdingTax,
  normalizeDeductionOptions,
  pagibigContribution,
  payPeriodMonthFraction,
  philhealthContribution,
  sssContribution,
  sssMonthlySalaryCredit
} from "../utils/governmentDeductions.js";

test("GSIS is 9% personal / 12% government share with no ceiling", () => {
  assert.deepEqual(gsisContribution(33000), { base: 33000, employee: 2970, employer: 3960 });
  assert.deepEqual(gsisContribution(200000), { base: 200000, employee: 18000, employer: 24000 });
});

test("PhilHealth is 5% split evenly within the ₱10k–₱100k band", () => {
  assert.deepEqual(philhealthContribution(8000), { base: 10000, employee: 250, employer: 250 });
  assert.deepEqual(philhealthContribution(33000), { base: 33000, employee: 825, employer: 825 });
  assert.deepEqual(philhealthContribution(150000), { base: 100000, employee: 2500, employer: 2500 });
  assert.deepEqual(philhealthContribution(20000, { selfPaid: true }), { base: 20000, employee: 1000, employer: 0 });
});

test("Pag-IBIG is 2%/2% on a ₱10,000 fund salary, 1% employee share at ₱1,500 and below", () => {
  assert.deepEqual(pagibigContribution(33000), { base: 10000, employee: 200, employer: 200 });
  assert.deepEqual(pagibigContribution(8000), { base: 8000, employee: 160, employer: 160 });
  assert.deepEqual(pagibigContribution(1500), { base: 1500, employee: 15, employer: 30 });
  assert.deepEqual(pagibigContribution(13200, { selfPaid: true }), { base: 10000, employee: 400, employer: 0 });
});

test("SSS monthly salary credit follows the ₱500 brackets from ₱5,000 to ₱35,000", () => {
  assert.equal(sssMonthlySalaryCredit(3000), 5000);
  assert.equal(sssMonthlySalaryCredit(5249.99), 5000);
  assert.equal(sssMonthlySalaryCredit(5250), 5500);
  assert.equal(sssMonthlySalaryCredit(13200), 13000);
  assert.equal(sssMonthlySalaryCredit(13250), 13500);
  assert.equal(sssMonthlySalaryCredit(34749.99), 34500);
  assert.equal(sssMonthlySalaryCredit(34750), 35000);
  assert.equal(sssMonthlySalaryCredit(90000), 35000);
});

test("SSS shares: 5% employee, 10% employer plus EC; voluntary members pay 15%", () => {
  assert.deepEqual(sssContribution(20000), { base: 20000, employee: 1000, employer: 2000, ec: 30 });
  assert.deepEqual(sssContribution(10000), { base: 10000, employee: 500, employer: 1000, ec: 10 });
  assert.deepEqual(sssContribution(13200, { selfPaid: true }), { base: 13000, employee: 1950, employer: 0, ec: 0 });
});

test("monthly withholding tax follows the 2023 TRAIN table", () => {
  assert.equal(monthlyWithholdingTax(20833), 0);
  assert.equal(monthlyWithholdingTax(25000), 625.05);
  assert.equal(monthlyWithholdingTax(33333), 1875);
  assert.equal(monthlyWithholdingTax(50000), 5208.4);
  assert.equal(monthlyWithholdingTax(100000), 16875.05);
  assert.equal(monthlyWithholdingTax(700000), 195208.35);
});

test("regular employee: GSIS + PhilHealth + Pag-IBIG with employer shares, PERA not taxed", () => {
  const result = computeGovernmentDeductions({
    employeeCategory: "regular",
    monthlyRate: 33000,
    basicEarned: 33000,
    allowance: 2000
  });
  assert.equal(result.gsis.employee, 2970);
  assert.equal(result.philhealth.employee, 825);
  assert.equal(result.pagibig.employee, 200);
  assert.equal(result.sss.employee, 0);
  // 33,000 − 2,970 − 825 − 200 = 29,005 taxable → (29,005 − 20,833) × 15%
  assert.equal(result.tax.taxableIncome, 29005);
  assert.equal(result.tax.withholding, 1225.8);
  assert.equal(result.nonTaxableAllowance, 2000);
  assert.equal(result.employeeTotal, 2970 + 825 + 200 + 1225.8);
  assert.equal(result.employerTotal, 3960 + 825 + 200);
});

test("regular employee on LWOP: GSIS follows pay actually earned, PhilHealth keeps the full basic", () => {
  const result = computeGovernmentDeductions({
    employeeCategory: "regular",
    monthlyRate: 33000,
    basicEarned: 31500,
    allowance: 0
  });
  assert.equal(result.gsis.employee, 2835);
  assert.equal(result.philhealth.employee, 825);
});

test("taxable allowance option adds the allowance to taxable compensation", () => {
  const result = computeGovernmentDeductions({
    employeeCategory: "regular",
    monthlyRate: 33000,
    basicEarned: 33000,
    allowance: 2000,
    options: { allowanceTaxable: true }
  });
  assert.equal(result.tax.taxableIncome, 31005);
  assert.equal(result.nonTaxableAllowance, 0);
});

test("JO/COS default: no contributions without consent, 10% EWT + 3% percentage tax", () => {
  const result = computeGovernmentDeductions({
    employeeCategory: "job_order",
    monthlyRate: 13200,
    basicEarned: 13200
  });
  assert.equal(result.options.contributionMode, "none");
  assert.equal(result.gsis.employee + result.sss.employee + result.philhealth.employee + result.pagibig.employee, 0);
  assert.equal(result.tax.ewt, 1320);
  assert.equal(result.tax.percentageTax, 396);
  assert.equal(result.tax.total, 1716);
  assert.equal(result.employerTotal, 0);
});

test("JO/COS with consent: voluntary SSS/PhilHealth/Pag-IBIG paid in full, no employer share", () => {
  const result = computeGovernmentDeductions({
    employeeCategory: "cos",
    monthlyRate: 20000,
    basicEarned: 20000,
    options: { contributionMode: "voluntary", taxMode: "pt_only" }
  });
  assert.equal(result.sss.employee, 3000);
  assert.equal(result.philhealth.employee, 1000);
  assert.equal(result.pagibig.employee, 400);
  assert.equal(result.gsis.employee, 0);
  assert.equal(result.tax.ewt, 0);
  assert.equal(result.tax.percentageTax, 600);
  assert.equal(result.employerTotal, 0);
});

test("options are normalized per category", () => {
  assert.deepEqual(normalizeDeductionOptions({ contributionMode: "none", taxMode: "ewt_pt" }, "regular"), {
    contributionMode: "mandatory",
    taxMode: "compensation",
    ewtRate: 0.1,
    allowanceTaxable: false
  });
  assert.equal(normalizeDeductionOptions({ contributionMode: "mandatory" }, "cos").contributionMode, "none");
  assert.equal(normalizeDeductionOptions('{"taxMode":"none","ewtRate":0.02}', "job_order").taxMode, "none");
  assert.equal(normalizeDeductionOptions({ ewtRate: 0.33 }, "job_order").ewtRate, 0.1);
  assert.equal(normalizeDeductionOptions({ ewtRate: 0.02 }, "job_order").ewtRate, 0.02);
});

test("pay period month fraction: semi-monthly halves add up to one month", () => {
  assert.equal(payPeriodMonthFraction("2026-11-01", "2026-11-15"), 0.5);
  assert.equal(payPeriodMonthFraction("2026-11-16", "2026-11-30"), 0.5);
  assert.equal(payPeriodMonthFraction("2026-12-01", "2026-12-15") + payPeriodMonthFraction("2026-12-16", "2026-12-31"), 1);
  assert.equal(payPeriodMonthFraction("2026-11-01", "2026-11-30"), 1);
  assert.equal(payPeriodMonthFraction("bad", "2026-11-30"), 1);
});

test("JO voluntary contributions are prorated for a half-month payroll", () => {
  const result = computeGovernmentDeductions({
    employeeCategory: "job_order",
    monthlyRate: 13200,
    basicEarned: 6600,
    options: { contributionMode: "voluntary", taxMode: "none" },
    periodFraction: 0.5
  });
  assert.equal(result.sss.employee, 975);
  assert.equal(result.philhealth.employee, 330);
  assert.equal(result.pagibig.employee, 200);
  assert.equal(result.tax.total, 0);
});

test("settings: defaults validate and invalid input is rejected", async () => {
  const { DEFAULT_DEDUCTION_SETTINGS, validateDeductionSettings, normalizeDeductionSettings } = await import("../utils/governmentDeductions.js");
  assert.deepEqual(validateDeductionSettings({}).value, JSON.parse(JSON.stringify(DEFAULT_DEDUCTION_SETTINGS)));
  assert.match(validateDeductionSettings({ gsis: { employeeRate: 120 } }).error, /GSIS personal share/);
  assert.match(validateDeductionSettings({ philhealth: { floor: 200000 } }).error, /floor/);
  assert.match(validateDeductionSettings({ tax: { brackets: [{ over: "x", base: 0, rate: 10 }] } }).error, /Tax bracket 1/);
  assert.match(validateDeductionSettings({ cosJoDefaults: { contributionMode: "mandatory" } }).error, /COS\/JO/);
  // Brackets are sorted; a bad section falls back to defaults when normalizing.
  const sorted = validateDeductionSettings({ tax: { brackets: [{ over: 50000, base: 100, rate: 20 }, { over: 25000, base: 0, rate: 10 }] } }).value;
  assert.deepEqual(sorted.tax.brackets.map((row) => row.over), [25000, 50000]);
  const mixed = normalizeDeductionSettings({ gsis: { employeeRate: 500 }, pagibig: { maxFundSalary: 15000 } });
  assert.equal(mixed.gsis.employeeRate, 9);
  assert.equal(mixed.pagibig.maxFundSalary, 15000);
});

test("configured rates drive the computation", async () => {
  const { validateDeductionSettings } = await import("../utils/governmentDeductions.js");
  const { value: settings } = validateDeductionSettings({
    pagibig: { maxFundSalary: 5000 },
    philhealth: { employeeRate: 3, employerRate: 3 },
    gsis: { enabled: true, employeeRate: 9, employerRate: 12 },
    tax: { brackets: [{ over: 20000, base: 0, rate: 10 }] },
    regularDefaults: { allowanceTaxable: true }
  });
  const result = computeGovernmentDeductions({ employeeCategory: "regular", monthlyRate: 30000, basicEarned: 30000, allowance: 1000, settings });
  assert.equal(result.pagibig.employee, 100);
  assert.equal(result.philhealth.employee, 900);
  assert.equal(result.gsis.employee, 2700);
  // allowance taxable by default now: 30,000 + 1,000 − 2,700 − 900 − 100 = 27,300
  assert.equal(result.tax.taxableIncome, 27300);
  assert.equal(result.tax.withholding, 730);
});

test("disabled agencies and tax are skipped; COS/JO defaults come from settings", async () => {
  const { validateDeductionSettings } = await import("../utils/governmentDeductions.js");
  const { value: settings } = validateDeductionSettings({
    sss: { enabled: false },
    tax: { enabled: false, percentageTaxRate: 1 },
    cosJoDefaults: { contributionMode: "voluntary", taxMode: "pt_only", ewtRate: 2 }
  });
  const result = computeGovernmentDeductions({ employeeCategory: "job_order", monthlyRate: 13200, basicEarned: 13200, settings });
  assert.equal(result.options.contributionMode, "voluntary");
  assert.equal(result.sss.employee, 0);
  assert.equal(result.philhealth.employee, 660);
  assert.equal(result.tax.mode, "none");
  assert.equal(result.tax.total, 0);
  assert.equal(normalizeDeductionOptions({}, "cos", settings).ewtRate, 0.02);
});
