import test from "node:test";
import assert from "node:assert/strict";
import { calculatePayrollLeaveDays } from "../utils/payrollLeaveRules.js";

const range = { payPeriodStart: "2026-11-02", payPeriodEnd: "2026-11-06" };

test("three approved vacation days with pay offset missing attendance days", () => {
  const result = calculatePayrollLeaveDays({
    ...range,
    attendanceDates: ["2026-11-02", "2026-11-06"],
    leaves: [{ startDate: "2026-11-03", endDate: "2026-11-05", status: "approved", payType: "with_pay" }]
  });
  assert.equal(result.approvedPaidLeaveDays, 3);
  assert.equal(result.unpaidLeaveDays, 0);
  assert.equal(result.unresolvedAttendanceDays, 0);
});

test("two approved sick leave days with pay do not become absences", () => {
  const result = calculatePayrollLeaveDays({
    ...range,
    attendanceDates: ["2026-11-02", "2026-11-05", "2026-11-06"],
    leaves: [{ startDate: "2026-11-03", endDate: "2026-11-04", status: "approved", payType: "with_pay" }]
  });
  assert.equal(result.approvedPaidLeaveDays, 2);
  assert.equal(result.unresolvedAttendanceDays, 0);
});

test("approved leave without pay is counted as unpaid leave", () => {
  const result = calculatePayrollLeaveDays({
    ...range,
    attendanceDates: ["2026-11-02", "2026-11-04", "2026-11-05", "2026-11-06"],
    leaves: [{ startDate: "2026-11-03", endDate: "2026-11-03", status: "approved", payType: "without_pay" }]
  });
  assert.equal(result.unpaidLeaveDays, 1);
  assert.equal(result.unresolvedAttendanceDays, 0);
});

test("exhausted credits classified by HR as without pay are deducted", () => {
  const result = calculatePayrollLeaveDays({
    ...range,
    attendanceDates: ["2026-11-02", "2026-11-04", "2026-11-05", "2026-11-06"],
    leaves: [{ startDate: "2026-11-03", endDate: "2026-11-03", status: "approved", payType: "without_pay" }]
  });
  assert.equal(result.approvedPaidLeaveDays, 0);
  assert.equal(result.unpaidLeaveDays, 1);
});

test("pending leave is flagged and is not counted as approved paid leave", () => {
  const result = calculatePayrollLeaveDays({
    ...range,
    attendanceDates: ["2026-11-02", "2026-11-04", "2026-11-05", "2026-11-06"],
    leaves: [{ startDate: "2026-11-03", endDate: "2026-11-03", status: "pending", payType: "with_pay" }]
  });
  assert.equal(result.pendingLeaveDays, 1);
  assert.equal(result.approvedPaidLeaveDays, 0);
});

test("rejected leave is ignored and the missing workday remains unresolved", () => {
  const result = calculatePayrollLeaveDays({
    ...range,
    attendanceDates: ["2026-11-02", "2026-11-04", "2026-11-05", "2026-11-06"],
    leaves: [{ startDate: "2026-11-03", endDate: "2026-11-03", status: "rejected", payType: "with_pay" }]
  });
  assert.equal(result.approvedPaidLeaveDays, 0);
  assert.equal(result.unpaidLeaveDays, 0);
  assert.equal(result.unresolvedAttendanceDays, 1);
});

test("half-day approved leave keeps fractions and duplicate dates are not double counted", () => {
  const result = calculatePayrollLeaveDays({
    ...range,
    attendanceDates: ["2026-11-02", "2026-11-04", "2026-11-05", "2026-11-06"],
    leaves: [
      { startDate: "2026-11-03", endDate: "2026-11-03", status: "approved", payType: "with_pay", startDayFraction: 0.5, endDayFraction: 0.5 },
      { startDate: "2026-11-03", endDate: "2026-11-03", status: "approved", payType: "with_pay", startDayFraction: 0.5, endDayFraction: 0.5 }
    ]
  });
  assert.equal(result.approvedPaidLeaveDays, 0.5);
  assert.equal(result.unresolvedAttendanceDays, 0.5);
});
