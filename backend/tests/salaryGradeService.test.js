import test from "node:test";
import assert from "node:assert/strict";
import {
  applyAssignedSalary,
  buildSalaryBasis,
  missingSalaryGradeMessage
} from "../utils/salaryGradeService.js";
import { lookupMonthlySalary } from "../utils/salarySchedule.js";

const employee = (overrides = {}) => ({
  id: 7,
  CompleteName: "Juan Dela Cruz",
  employeeBiometricId: "1003",
  employeeCategory: "regular",
  campus: "mpdo",
  salaryGrade: 15,
  salaryStep: 3,
  ...overrides
});

test("salary basis prices regular pay from the assigned SG and step", () => {
  const assigned = lookupMonthlySalary({ grade: 15, step: 3, date: "2026-11-01" });
  const basis = buildSalaryBasis({ employee: employee(), assigned });

  assert.equal(basis.status, "assigned");
  assert.equal(basis.usesSalaryGrade, true);
  assert.equal(basis.assignedSalary.label, "SG-15 Step 3");
  assert.equal(basis.rates.monthly, assigned.monthlySalary);
  assert.equal(basis.rates.daily, Math.round((assigned.monthlySalary / 22) * 100) / 100);
  assert.equal(basis.rates.hourly, Math.round((basis.rates.daily / 8) * 100) / 100);
  assert.equal(basis.rates.overtime.ordinary, Math.round(basis.rates.hourly * 1.25 * 100) / 100);
  assert.equal(basis.rates.overtime.restDay, Math.round(basis.rates.hourly * 1.5 * 100) / 100);
  assert.equal(basis.employee.employeeName, "Juan Dela Cruz");
});

test("salary basis flags regular/COS employees without an SG", () => {
  const basis = buildSalaryBasis({ employee: employee({ employeeCategory: "cos", salaryGrade: null, salaryStep: null }), assigned: null });
  assert.equal(basis.status, "missing_grade");
  assert.equal(basis.employeeCategory, "cos");
  assert.equal(basis.rates, null);
});

test("job order is paid on a daily rate, so SG never applies", () => {
  const assigned = lookupMonthlySalary({ grade: 4, step: 1 });
  const basis = buildSalaryBasis({ employee: employee({ employeeCategory: "job_order" }), assigned });
  assert.equal(basis.status, "daily_rate");
  assert.equal(basis.usesSalaryGrade, false);
  assert.equal(basis.rates, null);
});

test("the category chosen on the payroll form overrides the employee record", () => {
  const assigned = lookupMonthlySalary({ grade: 11, step: 1 });
  const asJobOrder = buildSalaryBasis({ employee: employee(), assigned, category: "job_order" });
  assert.equal(asJobOrder.status, "daily_rate");
  const asCos = buildSalaryBasis({ employee: employee({ employeeCategory: "job_order" }), assigned, category: "cos" });
  assert.equal(asCos.status, "assigned");
});

test("unknown biometric IDs are reported as not found", () => {
  const basis = buildSalaryBasis({ employee: null, assigned: null });
  assert.equal(basis.status, "not_found");
  assert.equal(basis.employee, null);
});

test("assigned SG overrides a typed salary grade amount for regular/COS only", () => {
  const assigned = lookupMonthlySalary({ grade: 11, step: 2 });
  const regular = applyAssignedSalary({ employeeCategory: "regular", salaryGrade: "SG 9", salaryGradeAmount: 1 }, assigned);
  assert.equal(regular.applied, true);
  assert.equal(regular.payload.salaryGradeAmount, assigned.monthlySalary);
  assert.equal(regular.payload.salaryGrade, "SG-11 Step 2");

  const jobOrder = applyAssignedSalary({ employeeCategory: "job_order", dailyRate: 600 }, assigned);
  assert.equal(jobOrder.applied, false);
});

test("missing SG message names the employee and category", () => {
  assert.match(missingSalaryGradeMessage("Ana Reyes", "cos"), /^Ana Reyes has no Salary Grade\/Step assigned\. COS pay/);
  assert.match(missingSalaryGradeMessage("", "regular"), /^This employee has no Salary Grade\/Step assigned\. Regular pay/);
});
