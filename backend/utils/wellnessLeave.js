// Wellness Leave for government employees. Pure helpers (no database access).
//
// Basis: CSC Resolution No. 2501292 (13 Nov 2025), issued as CSC Memorandum
// Circular No. 01, s. 2026 "Wellness Leave Policy", effective 1 January 2026.
//
//  • Up to 5 days a year (agency discretion, maximum 5), separate from the
//    15 days VL, 15 days SL and 3 days special leave; available from the date
//    of assumption of duty.
//  • Covers permanent, temporary, substitute, coterminous, fixed term,
//    contractual and casual employees (the "regular" category here). Contract
//    of service and job order workers only if their contract grants it, so
//    they are not covered by default.
//  • Taken either consecutively for at most 3 days at a time, or on separate
//    non-consecutive days.
//  • For mental health care, physical wellness activities or a general break
//    from work; the reason is confidential (Data Privacy Act of 2012).
//  • Filed at least 5 days ahead (emergencies: on return), recommended by the
//    immediate supervisor and approved by the head of office.
//  • Non-cumulative, not convertible to cash, and forfeited if not used within
//    the calendar year.

import { isWorkDay } from "./officialTime.js";

export const WELLNESS_DAYS_PER_YEAR = 5;
export const WELLNESS_MAX_CONSECUTIVE_DAYS = 3;
export const WELLNESS_EFFECTIVE_DATE = "2026-01-01";
export const WELLNESS_FILING_LEAD_DAYS = 5;
export const WELLNESS_COVERED_CATEGORIES = ["regular"];

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const dateOnly = (value) => String(value || "").slice(0, 10);
const ACTIVE = ["approved", "pending"];

const isValidDate = (value) => {
  if (!DATE_PATTERN.test(String(value || ""))) return false;
  const [year, month, day] = String(value).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

const eachDate = (start, end, fn) => {
  const from = new Date(`${dateOnly(start)}T00:00:00.000Z`);
  const to = new Date(`${dateOnly(end || start)}T00:00:00.000Z`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return;
  for (const cursor = new Date(from); cursor <= to; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    fn(cursor.toISOString().slice(0, 10), cursor);
  }
};

const addDays = (date, days) => {
  const cursor = new Date(`${dateOnly(date)}T00:00:00.000Z`);
  cursor.setUTCDate(cursor.getUTCDate() + days);
  return cursor.toISOString().slice(0, 10);
};

/** Whether an employee category gets wellness leave. */
export const isWellnessCovered = (employeeCategory) => WELLNESS_COVERED_CATEGORIES.includes(String(employeeCategory || "regular").toLowerCase());

/**
 * Wellness leave days a leave record uses: workdays in the employee's
 * official time, with half days on the first/last day. Returns the days and
 * the workday dates.
 */
export const wellnessDaysOf = (leave, schedule) => {
  const start = dateOnly(leave.startDate);
  const end = dateOnly(leave.endDate || start);
  const startFraction = Number(leave.startDayFraction ?? 1);
  const endFraction = Number(leave.endDayFraction ?? 1);
  let days = 0;
  const dates = [];
  eachDate(start, end, (key, date) => {
    if (!isWorkDay(schedule, date)) return;
    dates.push(key);
    if (start === end) days += Math.min(startFraction, endFraction);
    else if (key === start) days += startFraction;
    else if (key === end) days += endFraction;
    else days += 1;
  });
  return { days: round2(days), dates };
};

/**
 * Wellness leave for one calendar year. `leaves` are the employee's wellness
 * leave records (any year/status); rejected ones are listed but not counted.
 */
export const buildWellnessSummary = ({ leaves = [], schedule, year, employeeCategory, asOf }) => {
  const covered = isWellnessCovered(employeeCategory);
  const yearText = String(year);
  const entitlement = covered && `${yearText}-12-31` >= WELLNESS_EFFECTIVE_DATE ? WELLNESS_DAYS_PER_YEAR : 0;
  const records = leaves
    .filter((leave) => dateOnly(leave.startDate).slice(0, 4) === yearText)
    .map((leave) => ({
      id: leave.id,
      startDate: dateOnly(leave.startDate),
      endDate: dateOnly(leave.endDate || leave.startDate),
      startDayFraction: Number(leave.startDayFraction ?? 1),
      endDayFraction: Number(leave.endDayFraction ?? 1),
      status: leave.status || "approved",
      days: wellnessDaysOf(leave, schedule).days
    }))
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || Number(a.id) - Number(b.id));
  const sumOf = (status) => round2(records.filter((record) => record.status === status).reduce((total, record) => total + record.days, 0));
  const used = sumOf("approved");
  const pending = sumOf("pending");
  const remaining = round2(Math.max(0, entitlement - used - pending));
  const validUntil = `${yearText}-12-31`;
  const lapsed = Boolean(asOf && dateOnly(asOf) > validUntil);
  return {
    year: Number(year),
    covered,
    entitlement,
    used,
    pending,
    remaining: lapsed ? 0 : remaining,
    forfeited: lapsed ? remaining : 0,
    validUntil,
    lapsed,
    leaves: records
  };
};

/**
 * Checks a wellness leave before it is saved. `otherLeaves` are the
 * employee's other wellness leave records. Returns a list of problems
 * (empty = allowed).
 */
export const validateWellnessRequest = ({ leave, otherLeaves = [], schedule, employeeCategory }) => {
  const errors = [];
  if (!isWellnessCovered(employeeCategory)) {
    errors.push("Wellness leave covers permanent, temporary, coterminous, contractual and casual employees (CSC MC No. 01, s. 2026). Job order and contract of service workers get it only if their contract says so.");
    return errors;
  }
  const start = dateOnly(leave.startDate);
  const end = dateOnly(leave.endDate || start);
  if (!isValidDate(start) || !isValidDate(end) || end < start) {
    errors.push("Enter a valid date range.");
    return errors;
  }
  if (start < WELLNESS_EFFECTIVE_DATE) {
    errors.push("Wellness leave started on January 1, 2026 (CSC MC No. 01, s. 2026); earlier dates are not covered.");
    return errors;
  }
  if (start.slice(0, 4) !== end.slice(0, 4)) {
    errors.push("Wellness leave is counted per calendar year: file the days in each year as separate leaves.");
    return errors;
  }
  const fractions = [Number(leave.startDayFraction ?? 1), Number(leave.endDayFraction ?? 1)];
  if (fractions.some((value) => value !== 1 && value !== 0.5)) {
    errors.push("Choose a half or whole day for wellness leave.");
  }
  const { days, dates } = wellnessDaysOf(leave, schedule);
  if (days <= 0) {
    errors.push("The dates have no workdays in the employee's official time.");
    return errors;
  }

  const year = start.slice(0, 4);
  const others = otherLeaves.filter((other) => other.id !== leave.id
    && ACTIVE.includes(String(other.status || "approved"))
    && dateOnly(other.startDate).slice(0, 4) === year);

  if (ACTIVE.includes(String(leave.status || "approved"))) {
    // At most 3 workdays in a row, counting wellness leaves right next to it
    // (a Mon–Wed leave followed by Thursday is 4 consecutive days).
    const taken = new Set(dates);
    others.forEach((other) => wellnessDaysOf(other, schedule).dates.forEach((date) => taken.add(date)));
    const runAround = (date) => {
      let count = 1;
      for (const step of [-1, 1]) {
        let cursor = addDays(date, step);
        // Rest days do not break the run (Fri + Mon are consecutive workdays).
        for (let guard = 0; guard < 14; guard += 1) {
          if (taken.has(cursor)) { count += 1; cursor = addDays(cursor, step); continue; }
          if (!isWorkDay(schedule, new Date(`${cursor}T00:00:00.000Z`))) { cursor = addDays(cursor, step); continue; }
          break;
        }
      }
      return count;
    };
    const longest = dates.reduce((max, date) => Math.max(max, runAround(date)), 0);
    if (longest > WELLNESS_MAX_CONSECUTIVE_DAYS) {
      errors.push(dates.length > WELLNESS_MAX_CONSECUTIVE_DAYS
        ? `Wellness leave can be taken for at most ${WELLNESS_MAX_CONSECUTIVE_DAYS} consecutive days at a time.`
        : `This would make ${longest} consecutive days of wellness leave together with another wellness leave; at most ${WELLNESS_MAX_CONSECUTIVE_DAYS} at a time.`);
    }

    const alreadyUsed = round2(others.reduce((total, other) => total + wellnessDaysOf(other, schedule).days, 0));
    if (round2(alreadyUsed + days) > WELLNESS_DAYS_PER_YEAR) {
      const left = round2(Math.max(0, WELLNESS_DAYS_PER_YEAR - alreadyUsed));
      errors.push(`Not enough wellness leave: this needs ${days} day${days === 1 ? "" : "s"} but only ${left} of the ${WELLNESS_DAYS_PER_YEAR} days ${left === 1 ? "is" : "are"} left for ${year}.`);
    }
  }
  return errors;
};

/** The earliest start date for wellness leave applied for on `filedOn` (5 days ahead). */
export const earliestWellnessStart = (filedOn) => addDays(filedOn, WELLNESS_FILING_LEAD_DAYS);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const longDate = (value) => {
  const [year, month, day] = dateOnly(value).split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
};

/**
 * Rules for wellness leave an employee applies for in their portal: at least
 * 5 days before the leave starts, and at most 3 days per application.
 * Returns a list of problems (empty = allowed).
 */
export const validateWellnessApplication = ({ leave, filedOn, schedule }) => {
  const errors = [];
  const start = dateOnly(leave.startDate);
  const end = dateOnly(leave.endDate || start);
  if (!isValidDate(start) || !isValidDate(end) || end < start) return ["Enter a valid date range."];
  const earliest = earliestWellnessStart(filedOn);
  if (start < earliest) {
    errors.push(`Wellness leave must be applied for at least ${WELLNESS_FILING_LEAD_DAYS} days before it starts. If you apply today, the earliest start date is ${longDate(earliest)}.`);
  }
  const { days, dates } = wellnessDaysOf(leave, schedule);
  if (dates.length > WELLNESS_MAX_CONSECUTIVE_DAYS || days > WELLNESS_MAX_CONSECUTIVE_DAYS) {
    errors.push(`Wellness leave can be applied for at most ${WELLNESS_MAX_CONSECUTIVE_DAYS} days at a time; these dates have ${dates.length} workdays.`);
  }
  return errors;
};

/** True when a leave is filed less than 5 days before it starts (allowed, but HR should note the emergency). */
export const isLateWellnessFiling = (startDate, filedOn) => Boolean(filedOn && dateOnly(startDate) < addDays(filedOn, WELLNESS_FILING_LEAD_DAYS));
