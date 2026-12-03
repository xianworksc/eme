import test from "node:test";
import assert from "node:assert/strict";
import {
  SALARY_TRANCHES,
  applyAdoptionRate,
  buildScheduleTable,
  getTrancheForDate,
  lookupMonthlySalary,
  parseSalaryGrade,
  parseSalaryStep
} from "../utils/salarySchedule.js";
import { applyAssignedSalary } from "../utils/salaryGradeService.js";

test("every tranche has SG 1-32 with 8 steps and SG 33 with 2 steps", () => {
  for (const tranche of SALARY_TRANCHES) {
    assert.equal(tranche.rates.length, 33);
    tranche.rates.forEach((row, index) => assert.equal(row.length, index === 32 ? 2 : 8));
  }
});

test("rates strictly increase by step, by grade and by tranche", () => {
  SALARY_TRANCHES.forEach((tranche, trancheIndex) => {
    tranche.rates.forEach((row, gradeIndex) => {
      row.forEach((rate, stepIndex) => {
        if (stepIndex > 0) assert.ok(rate > row[stepIndex - 1], `T${tranche.tranche} SG${gradeIndex + 1} S${stepIndex + 1}`);
        if (gradeIndex > 0 && stepIndex === 0) assert.ok(rate > tranche.rates[gradeIndex - 1][0]);
        if (trancheIndex > 0) assert.ok(rate > SALARY_TRANCHES[trancheIndex - 1].rates[gradeIndex][stepIndex]);
      });
    });
  });
});

test("matches DBM NBC 601 illustrative examples (third tranche, 2026)", () => {
  assert.equal(lookupMonthlySalary({ grade: 11, step: 1, date: "2026-03-01" }).monthlySalary, 31705);
  assert.equal(lookupMonthlySalary({ grade: 18, step: 1, date: "2026-03-01" }).monthlySalary, 53818);
  assert.equal(lookupMonthlySalary({ grade: 18, step: 2, date: "2026-03-01" }).monthlySalary, 54371);
  assert.equal(lookupMonthlySalary({ grade: 7, step: 5, date: "2026-03-01" }).monthlySalary, 21539);
  assert.equal(lookupMonthlySalary({ grade: 10, step: 8, date: "2026-03-01" }).monthlySalary, 28456);
  assert.equal(lookupMonthlySalary({ grade: 8, step: 8, date: "2026-03-01" }).monthlySalary, 23883);
});

test("second tranche values from NBC 597 used for 2025 pay periods", () => {
  assert.equal(lookupMonthlySalary({ grade: 11, step: 1, date: "2025-12-31" }).monthlySalary, 30024);
  assert.equal(lookupMonthlySalary({ grade: 8, step: 1, date: "2025-06-15" }).monthlySalary, 21448);
});

test("tranche is picked by pay-period date, or fixed by settings", () => {
  assert.equal(getTrancheForDate("2024-05-01").tranche, 1);
  assert.equal(getTrancheForDate("2026-12-31").tranche, 3);
  assert.equal(getTrancheForDate("2027-01-01").tranche, 4);
  assert.equal(lookupMonthlySalary({ grade: 1, step: 1, date: "2027-02-01", settings: { tranche: 3 } }).monthlySalary, 14634);
});

test("fourth tranche typos in the published EO text are corrected", () => {
  assert.equal(lookupMonthlySalary({ grade: 4, step: 4, settings: { tranche: 4 } }).monthlySalary, 18571);
  assert.equal(lookupMonthlySalary({ grade: 14, step: 5, settings: { tranche: 4 } }).monthlySalary, 42040);
});

test("LGU adoption rate is applied and rounded to the peso", () => {
  assert.equal(applyAdoptionRate(31705, 90), 28535);
  const salary = lookupMonthlySalary({ grade: 11, step: 1, date: "2026-01-15", settings: { adoptionRate: 80 } });
  assert.equal(salary.officialRate, 31705);
  assert.equal(salary.monthlySalary, 25364);
  assert.equal(buildScheduleTable({ settings: { adoptionRate: 65 }, tranche: 3 }).grades[0].steps[0].monthlySalary, 9512);
});

test("grade/step parsing and validation", () => {
  assert.equal(parseSalaryGrade("SG-11"), 11);
  assert.equal(parseSalaryGrade("sg 7"), 7);
  assert.equal(parseSalaryGrade(34), null);
  assert.equal(parseSalaryStep(3, 33), null);
  assert.equal(parseSalaryStep(2, 33), 2);
  assert.equal(parseSalaryStep(9, 10), null);
  assert.equal(lookupMonthlySalary({ grade: 33, step: 3 }), null);
});

test("assigned salary overrides regular/COS payroll but not job order", () => {
  const assigned = lookupMonthlySalary({ grade: 11, step: 2, date: "2026-11-01" });
  const regular = applyAssignedSalary({ employeeCategory: "regular", salaryGradeAmount: 1000 }, assigned);
  assert.equal(regular.applied, true);
  assert.equal(regular.payload.salaryGradeAmount, 31820);
  assert.equal(regular.payload.salaryGrade, "SG-11 Step 2");

  const jobOrder = applyAssignedSalary({ employeeCategory: "job_order", dailyRate: 500 }, assigned);
  assert.equal(jobOrder.applied, false);
  assert.equal(jobOrder.payload.salaryGradeAmount, undefined);
});
