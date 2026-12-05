// Batch payroll helpers (pure; no database access).
//
// The pay period is a whole month by default (half 0: the 1st to the last
// day), paid as one monthly payslip with the full monthly basic, PERA and
// contributions. Offices that still pay twice a month can prepare the
// 1st–15th (half 1) and 16th–last day (half 2) instead: regular and COS staff
// then receive half of the monthly basic each period, contributions and tax
// are split evenly between the halves and the month's PERA is paid in full
// with the first half (none on the second). Job
// order pay is always the daily rate × days worked in the period.

import { sumDeductionItems } from "./payslipDeductions.js";
import { DEFAULT_PAYSLIP_SETTINGS, peraForHalf, peraForPeriod } from "./organizationSettings.js";

// Default PERA (₱2,000 a month for regular employees); admins change it in
// Settings → Payslip.
const DEFAULT_PERA = DEFAULT_PAYSLIP_SETTINGS.pera;

const pad = (value) => String(value).padStart(2, "0");
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * A pay period of one month: half 0 = the whole month (monthly payroll),
 * 1 = the 1st–15th, 2 = the 16th–last day. `frequency` is the payslip's pay
 * frequency and `share` the part of the monthly pay it covers.
 */
export const payPeriod = (year, month, half = 0) => {
  const y = Number(year);
  const m = Number(month);
  const h = half === "month" || half === "" || half === null || half === undefined ? 0 : Number(half);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) return null;
  if (!Number.isInteger(m) || m < 1 || m > 12) return null;
  if (h !== 0 && h !== 1 && h !== 2) return null;
  const last = daysInMonth(y, m);
  const start = `${y}-${pad(m)}-${h === 2 ? "16" : "01"}`;
  const end = `${y}-${pad(m)}-${h === 1 ? "15" : pad(last)}`;
  return {
    year: y,
    month: m,
    half: h,
    start,
    end,
    frequency: h === 0 ? "monthly" : "semi_monthly",
    share: h === 0 ? 1 : 0.5,
    label: formatPeriodLabel(start, end)
  };
};

/** A half-month period (half 1 or 2). */
export const semiMonthlyPeriod = (year, month, half) => (
  Number(half) === 1 || Number(half) === 2 ? payPeriod(year, month, half) : null
);

/**
 * Accepts either { year, month, half } or { payPeriodStart, payPeriodEnd }
 * and returns the matching pay period, or null when the dates are not
 * exactly a whole month, the 1st–15th or the 16th–end of one month.
 */
export const parsePayPeriod = (input = {}) => {
  if (input.year !== undefined && input.month !== undefined) {
    return payPeriod(input.year, input.month, input.half);
  }
  const start = String(input.payPeriodStart || "").trim().match(DATE_RE);
  const end = String(input.payPeriodEnd || "").trim().match(DATE_RE);
  if (!start || !end) return null;
  const year = Number(start[1]);
  const month = Number(start[2]);
  const half = start[3] === "16" ? 2
    : start[3] === "01" && Number(end[3]) === daysInMonth(year, month) ? 0
      : start[3] === "01" ? 1 : -1;
  const period = payPeriod(year, month, half);
  if (!period) return null;
  return period.start === input.payPeriodStart.trim() && period.end === input.payPeriodEnd.trim() ? period : null;
};

/** Like parsePayPeriod, but only half-month periods. */
export const parseSemiMonthlyPeriod = (input = {}) => {
  const period = parsePayPeriod(input);
  return period && period.half !== 0 ? period : null;
};

export const currentSemiMonthlyPeriod = (date = new Date()) => {
  const d = date instanceof Date ? date : new Date(date);
  return semiMonthlyPeriod(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate() <= 15 ? 1 : 2);
};

export const formatPeriodLabel = (start, end) => {
  const a = String(start || "").match(DATE_RE);
  const b = String(end || "").match(DATE_RE);
  if (!a || !b) return `${start || ""} – ${end || ""}`;
  const month = MONTHS[Number(a[2]) - 1];
  if (a[1] === b[1] && a[2] === b[2]) return `${month} ${Number(a[3])}–${Number(b[3])}, ${a[1]}`;
  return `${month} ${Number(a[3])}, ${a[1]} – ${MONTHS[Number(b[2]) - 1]} ${Number(b[3])}, ${b[1]}`;
};

const money = (value) => Math.round((Number(value) || 0) * 100) / 100;

/**
 * Recurring amounts carried from the last payslip, converted between pay
 * frequencies: a monthly amount is halved for a half-month payslip and a
 * half-month amount doubled for a monthly one.
 */
export const toPeriodAmount = (value, sourceFrequency, targetFrequency = "semi_monthly") => {
  const amount = Number(value) || 0;
  const source = sourceFrequency === "semi_monthly" ? "semi_monthly" : "monthly";
  const target = targetFrequency === "semi_monthly" ? "semi_monthly" : "monthly";
  if (source === target) return money(amount);
  return money(target === "semi_monthly" ? amount / 2 : amount * 2);
};

export const toSemiMonthlyAmount = (value, sourceFrequency) => toPeriodAmount(value, sourceFrequency, "semi_monthly");

/**
 * The editable starting values for one employee's payslip.
 * `defaults` is the result of resolvePayslipDefaults (last payslip or
 * legacy profile) or null; `pera` is the admin's PERA setting
 * ({ monthlyAmount, categories }); `frequency` is the pay period's
 * ("monthly" or "semi_monthly") and `half` its half (0 whole month, 1 first,
 * 2 second). PERA is paid in full with the first half and not on the second;
 * half-month callers that pass no half get the older even split.
 */
export const buildPayslipInputs = ({ employeeCategory, defaults, pera = DEFAULT_PERA, frequency = "monthly", half }) => {
  const category = ["regular", "cos", "job_order"].includes(employeeCategory) ? employeeCategory : "regular";
  const sameCategory = Boolean(defaults) && String(defaults.employeeCategory || "").toLowerCase() === category;
  const sourceFrequency = defaults?.payFrequency || "monthly";
  const carry = (key) => (defaults ? toPeriodAmount(defaults[key] || 0, sourceFrequency, frequency) : 0);
  // Loans on the last payslip come from the standing deductions again; only
  // its one-time "other" amount carries over.
  const carriedItems = defaults ? toPeriodAmount(sumDeductionItems(defaults.deductionItems), sourceFrequency, frequency) : 0;
  const evenShare = peraForPeriod(pera, category, frequency === "semi_monthly" ? 0.5 : 1);
  const peraAmount = frequency === "semi_monthly" && half === undefined
    ? evenShare
    : peraForHalf(pera, category, frequency === "semi_monthly" ? half : 0);

  // Other allowances (subsistence, laundry, …) carry over from the last
  // payslip. Payslips made before PERA had its own field kept PERA inside
  // the allowance (an even share per period then), so that share is taken out.
  let allowance = carry("allowance");
  if (defaults && (defaults.pera === null || defaults.pera === undefined)) {
    allowance = Math.max(0, money(allowance - evenShare));
  }

  return {
    employeeCategory: category,
    salaryGrade: sameCategory ? defaults.salaryGrade || null : null,
    salaryGradeAmount: sameCategory ? Number(defaults.salaryGradeAmount || 0) : 0,
    dailyRate: sameCategory ? Number(defaults.dailyRate || 0) : 0,
    pera: peraAmount,
    allowance,
    otherDeduction: Math.max(0, money(carry("otherDeduction") - carriedItems)),
    taxDeduction: carry("taxDeduction"),
    sssDeduction: carry("sssDeduction"),
    gsisDeduction: carry("gsisDeduction"),
    philhealthDeduction: carry("philhealthDeduction"),
    pagibigDeduction: carry("pagibigDeduction"),
    autoGovernmentDeductions: defaults ? defaults.autoGovernmentDeductions !== false : true,
    deductionOptions: sameCategory ? defaults.deductionOptions : null
  };
};

/** Half-month starting values (kept for existing callers). */
export const buildSemiMonthlyInputs = (options) => buildPayslipInputs({ frequency: "semi_monthly", ...options });

export const BATCH_EDITABLE_FIELDS = [
  "pera",
  "allowance",
  "overtimeHours",
  "overtimeRate",
  "otherDeduction",
  "dailyRate",
  "deductedDays",
  "paidDays",
  "autoGovernmentDeductions",
  "taxDeduction",
  "sssDeduction",
  "gsisDeduction",
  "philhealthDeduction",
  "pagibigDeduction",
  "remarks"
];

const MONEY_FIELDS = ["pera", "allowance", "overtimeRate", "otherDeduction", "dailyRate", "taxDeduction", "sssDeduction", "gsisDeduction", "philhealthDeduction", "pagibigDeduction"];

/**
 * Cleans the reviewer's edits for one row. Unknown keys are dropped,
 * numbers must be finite and ≥ 0. Returns { overrides, errors }.
 */
export const sanitizeBatchOverrides = (raw) => {
  const overrides = {};
  const errors = [];
  if (!raw || typeof raw !== "object") return { overrides, errors };
  // Per-loan amounts: item_<standing deduction id>.
  for (const [key, rawValue] of Object.entries(raw)) {
    const match = /^item_(\d{1,10})$/.exec(key);
    if (!match || rawValue === undefined || rawValue === null || rawValue === "") continue;
    const value = Number(rawValue);
    if (!Number.isFinite(value) || value < 0) {
      errors.push("Loan and deduction amounts must be 0 or more.");
      continue;
    }
    overrides.items = { ...(overrides.items || {}), [match[1]]: money(value) };
  }
  for (const key of BATCH_EDITABLE_FIELDS) {
    if (raw[key] === undefined || raw[key] === null || raw[key] === "") continue;
    if (key === "remarks") {
      overrides.remarks = String(raw.remarks).trim().slice(0, 500);
      continue;
    }
    if (key === "autoGovernmentDeductions") {
      overrides.autoGovernmentDeductions = raw[key] === true || raw[key] === "true";
      continue;
    }
    const value = Number(raw[key]);
    if (!Number.isFinite(value) || value < 0) {
      errors.push(`${key} must be a number of 0 or more.`);
      continue;
    }
    if ((key === "deductedDays" || key === "paidDays") && value > 31) {
      errors.push(`${key} cannot be more than 31.`);
      continue;
    }
    if (key === "overtimeHours" && value > 300) {
      errors.push("overtimeHours cannot be more than 300.");
      continue;
    }
    overrides[key] = MONEY_FIELDS.includes(key) ? money(value) : Number(value.toFixed(2));
  }
  return { overrides, errors };
};

/**
 * Applies sanitized overrides to a salary payload (inputs + attendance data
 * from resolvePayrollAttendance) before computeSalaryBreakdown.
 *  - deductedDays: total unpaid days (absences/LWOP) for regular/COS
 *  - paidDays:     days paid for job order workers
 */
export const applyBatchOverrides = (payload, overrides = {}) => {
  const next = { ...payload };
  for (const key of MONEY_FIELDS) {
    if (overrides[key] !== undefined) next[key] = overrides[key];
  }
  if (overrides.overtimeHours !== undefined) next.overtimeHours = overrides.overtimeHours;
  if (overrides.autoGovernmentDeductions !== undefined) next.autoGovernmentDeductions = overrides.autoGovernmentDeductions;
  if (overrides.deductedDays !== undefined && next.employeeCategory !== "job_order") {
    next.payrollLeaveApplied = true;
    next.unpaidLeaveDays = 0;
    next.inferredAbsentDays = overrides.deductedDays;
    next.absentDays = Math.ceil(overrides.deductedDays);
  }
  if (overrides.paidDays !== undefined && next.employeeCategory === "job_order") {
    next.payrollLeaveApplied = true;
    next.payablePresentDays = overrides.paidDays;
  }
  return next;
};

/**
 * Review flags for one row, shown to the reviewer before anything is saved.
 * level "block" rows cannot be created until fixed; "warn" rows can.
 */
export const batchRowFlags = ({ resolution, existingRecord, error, period, today, hasAccount, computation, undeducted = [], minimumNetPay = 0 }) => {
  const flags = [];
  const skippedForFloor = undeducted.filter((item) => !/reviewer/i.test(item.reason || ""));
  if (skippedForFloor.length) {
    flags.push({
      level: "warn",
      code: "undeducted",
      message: `${skippedForFloor.length} loan/deduction${skippedForFloor.length === 1 ? " was" : "s were"} not taken so net pay stays at least ₱${Number(minimumNetPay).toLocaleString("en-PH", { minimumFractionDigits: 2 })}: ${skippedForFloor.map((item) => item.label).join(", ")}. ${skippedForFloor.length === 1 ? "It is" : "They are"} printed on the payslip as undeducted.`
    });
  }
  if (computation && !error && minimumNetPay > 0 && Number(computation.netSalary) < minimumNetPay && Number(computation.grossSalary || 0) > 0) {
    flags.push({
      level: "warn",
      code: "below_minimum_net",
      message: `Net pay is below the ₱${Number(minimumNetPay).toLocaleString("en-PH", { minimumFractionDigits: 2 })} minimum take-home pay (GAA). Review the deductions.`
    });
  }
  if (existingRecord) {
    const samePeriod = !period || (existingRecord.payPeriodStart === undefined)
      || (String(existingRecord.payPeriodStart).slice(0, 10) === period.start && String(existingRecord.payPeriodEnd).slice(0, 10) === period.end);
    flags.push({
      level: "block",
      code: "exists",
      message: samePeriod
        ? `A payslip for this period already exists (${existingRecord.payslipStatus || "draft"}).`
        : `A payslip for ${formatPeriodLabel(String(existingRecord.payPeriodStart).slice(0, 10), String(existingRecord.payPeriodEnd).slice(0, 10))} already covers part of this period (${existingRecord.payslipStatus || "draft"}).`
    });
  }
  if (error) flags.push({ level: "block", code: "error", message: error });
  if (computation && !error && Number(computation.grossSalary || 0) + Number(computation.overtimePay || 0) <= 0) {
    flags.push({ level: "warn", code: "zero_pay", message: "No pay was computed for this period (no days paid). Left unselected; enter the days or leave it out." });
  }
  if (!hasAccount) flags.push({ level: "warn", code: "no_account", message: "No employee account is linked, so the payslip cannot be sent to anyone." });
  const leave = resolution?.leavePayroll;
  if (leave?.pendingLeaveDays > 0) {
    flags.push({ level: "warn", code: "pending_leave", message: `${leave.pendingLeaveDays} pending leave day(s) in this period.` });
  }
  if (leave?.unresolvedAttendanceDays > 0) {
    flags.push({ level: "warn", code: "unresolved", message: `${leave.unresolvedAttendanceDays} workday(s) have no attendance upload or approved leave; they are not deducted unless you enter them.` });
  }
  if (period && today && period.end >= today) {
    flags.push({ level: "warn", code: "open_period", message: "This pay period has not ended yet; later workdays may count as absent." });
  }
  return flags;
};
