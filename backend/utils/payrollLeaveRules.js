import { DEFAULT_OFFICIAL_TIME, isWorkDay } from "./officialTime.js";

const dateKey = (date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
const dateFraction = (leave, date) => {
  const key = dateKey(date);
  const start = String(leave.startDate || "").slice(0, 10);
  const end = String(leave.endDate || start).slice(0, 10);
  if (key < start || key > end) return 0;
  const startFraction = Math.max(0, Math.min(1, Number(leave.startDayFraction ?? 1)));
  const endFraction = Math.max(0, Math.min(1, Number(leave.endDayFraction ?? 1)));
  if (start === end) return Math.min(startFraction, endFraction);
  if (key === start) return startFraction;
  if (key === end) return endFraction;
  return 1;
};

/**
 * `officialTime` is the employee's schedule (utils/officialTime.js). Only its
 * workdays are payable/absent days, so the rest day of a compressed work week
 * is never deducted.
 */
export const calculatePayrollLeaveDays = ({ payPeriodStart, payPeriodEnd, attendanceDates = [], leaves = [], officialTime = DEFAULT_OFFICIAL_TIME }) => {
  const start = new Date(`${payPeriodStart}T00:00:00.000Z`);
  const end = new Date(`${payPeriodEnd}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return { workingDays: 0, presentDays: 0, approvedPaidLeaveDays: 0, unpaidLeaveDays: 0, absentDays: 0, pendingLeaveDays: 0, unresolvedAttendanceDays: 0, payablePresentDays: 0 };
  }

  const present = new Set(attendanceDates.map((date) => String(date).slice(0, 10)));
  let workingDays = 0;
  let presentDays = 0;
  let approvedPaidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  let absentDays = 0;
  let pendingLeaveDays = 0;
  let unresolvedAttendanceDays = 0;
  let paidLeaveOnAbsentDates = 0;
  let unpaidLeaveOnPresentDates = 0;

  for (let cursor = new Date(start); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    // Rest days in the employee's official time (weekends, or Friday in a
    // Mon–Thu compressed work week) are not absences or leave days.
    if (!isWorkDay(officialTime, cursor)) continue;
    workingDays += 1;
    const key = dateKey(cursor);
    const worked = present.has(key);
    if (worked) presentDays += 1;

    const portions = { with_pay: 0, without_pay: 0, pending: 0 };
    leaves.forEach((leave) => {
      const fraction = dateFraction(leave, cursor);
      if (!fraction) return;
      const status = String(leave.status || "").toLowerCase();
      if (status === "pending") portions.pending = Math.max(portions.pending, fraction);
      else if (status === "approved" && leave.payType === "without_pay") portions.without_pay = Math.max(portions.without_pay, fraction);
      else if (status === "approved") portions.with_pay = Math.max(portions.with_pay, fraction);
    });

    const unpaid = Math.min(1, portions.without_pay);
    const paid = Math.min(1 - unpaid, portions.with_pay);
    const pending = Math.min(1 - unpaid - paid, portions.pending);
    approvedPaidLeaveDays += paid;
    unpaidLeaveDays += unpaid;
    pendingLeaveDays += pending;
    if (worked) unpaidLeaveOnPresentDates += unpaid;
    else {
      paidLeaveOnAbsentDates += paid;
      // A weekday with no punch and no approved/pending leave is treated as an
      // absence for payroll. Paid leave and pending applications are excluded.
      absentDays += Math.max(0, 1 - unpaid - paid - pending);
    }
  }

  const roundDays = (value) => Number(value.toFixed(2));
  return {
    workingDays,
    presentDays,
    approvedPaidLeaveDays: roundDays(approvedPaidLeaveDays),
    unpaidLeaveDays: roundDays(unpaidLeaveDays),
    absentDays: roundDays(absentDays),
    pendingLeaveDays: roundDays(pendingLeaveDays),
    unresolvedAttendanceDays: roundDays(unresolvedAttendanceDays),
    payablePresentDays: roundDays(Math.max(0, presentDays + paidLeaveOnAbsentDates - unpaidLeaveOnPresentDates))
  };
};
