import test from "node:test";
import assert from "node:assert/strict";
import {
  OFFICIAL_TIME_PRESETS,
  countWorkDays,
  describeOfficialTime,
  evaluateAttendanceRecord,
  evaluateWorkDay,
  isLateArrival,
  isWorkDay,
  parseClock,
  requiredMinutesPerDay,
  resolveOfficialTime,
  validateOfficialTime,
  weeklyHours
} from "../utils/officialTime.js";
import { calculatePayrollLeaveDays } from "../utils/payrollLeaveRules.js";
import { buildAttendanceSummary } from "../utils/attendanceSummary.js";
import { detectAttendanceAnomaly } from "../utils/anomalyDetection.js";

const { standard, compressed, flexitime } = OFFICIAL_TIME_PRESETS;

test("presets render 40-hour weeks", () => {
  assert.equal(requiredMinutesPerDay(standard), 8 * 60);
  assert.equal(requiredMinutesPerDay(compressed), 10 * 60);
  assert.equal(requiredMinutesPerDay(flexitime), 8 * 60);
  assert.equal(weeklyHours(standard), 40);
  assert.equal(weeklyHours(compressed), 40);
  assert.equal(describeOfficialTime(compressed), "Mon–Thu, 7:00 AM – 6:00 PM (10 hrs/day)");
  assert.equal(describeOfficialTime(flexitime), "Mon–Fri, arrive 7:00 AM–9:00 AM (8 hrs/day)");
});

test("parseClock accepts 24-hour, 12-hour and seconds formats", () => {
  assert.equal(parseClock("07:30"), 450);
  assert.equal(parseClock("7:30 AM"), 450);
  assert.equal(parseClock("6:00 PM"), 1080);
  assert.equal(parseClock("12:05 AM"), 5);
  assert.equal(parseClock("17:45:12"), 1065);
  assert.equal(parseClock("nope"), null);
});

test("validation rejects unusable schedules and normalizes good ones", () => {
  assert.match(validateOfficialTime({ workDays: [], timeIn: "08:00", timeOut: "17:00" }).error, /workday/);
  assert.match(validateOfficialTime({ workDays: [1], timeIn: "17:00", timeOut: "08:00" }).error, /later than time in/);
  assert.match(validateOfficialTime({ workDays: [1], timeIn: "08:00", timeOut: "17:00", breakStart: "18:00", breakEnd: "19:00" }).error, /break must fall/);
  assert.match(validateOfficialTime({ arrangement: "flexitime", workDays: [1], timeIn: "07:00", timeOut: "16:00" }).error, /latest arrival/);
  assert.match(validateOfficialTime({ workDays: [1], timeIn: "08:00", timeOut: "17:00", graceMinutes: 90 }).error, /Grace/);

  const { value } = validateOfficialTime({ arrangement: "compressed", workDays: ["4", 1, 2, 3, 3], timeIn: "7:00 AM", timeOut: "6:00 PM", breakStart: "12:00 PM", breakEnd: "1:00 PM" });
  assert.deepEqual(value.workDays, [1, 2, 3, 4]);
  assert.equal(value.timeIn, "07:00");
  assert.equal(value.timeOut, "18:00");
  assert.equal(value.graceMinutes, 0);
});

test("a Mon–Thu compressed week treats Friday as a rest day", () => {
  assert.equal(isWorkDay(compressed, "2026-11-05"), true); // Thursday
  assert.equal(isWorkDay(compressed, "2026-11-06"), false); // Friday
  assert.equal(isWorkDay(standard, "2026-11-06"), true);
  // November 2026: 21 weekdays, 17 Monday–Thursday days.
  assert.equal(countWorkDays(standard, "2026-11-01", "2026-11-30"), 21);
  assert.equal(countWorkDays(compressed, "2026-11-01", "2026-11-30"), 17);
});

test("a 10-hour day is neither late nor undertime when the official time is rendered", () => {
  assert.deepEqual(evaluateWorkDay(compressed, { arrival: "6:55 AM", departure: "6:00 PM" }), {
    lateMinutes: 0,
    earlyOutMinutes: 0,
    undertimeMinutes: 0,
    expectedDeparture: "18:00"
  });
  // Under the old fixed 8-hour/7:30 rules this employee looked fine at 5 PM;
  // on a compressed schedule leaving at 5 PM is one hour of undertime.
  assert.equal(evaluateWorkDay(compressed, { arrival: "7:00 AM", departure: "5:00 PM" }).undertimeMinutes, 60);
  assert.equal(evaluateWorkDay(compressed, { arrival: "7:20 AM", departure: "6:00 PM" }).lateMinutes, 20);
});

test("grace minutes delay tardiness but count once exceeded", () => {
  const withGrace = { ...standard, graceMinutes: 5 };
  assert.equal(isLateArrival(withGrace, "8:05 AM"), false);
  assert.equal(isLateArrival(withGrace, "8:06 AM"), true);
  assert.equal(evaluateWorkDay(withGrace, { arrival: "8:06 AM", departure: "5:00 PM" }).lateMinutes, 6);
});

test("flexitime expects the required hours from the actual arrival", () => {
  const early = evaluateWorkDay(flexitime, { arrival: "7:00 AM", departure: "4:00 PM" });
  assert.equal(early.undertimeMinutes, 0);
  const late = evaluateWorkDay(flexitime, { arrival: "8:30 AM", departure: "5:00 PM" });
  assert.deepEqual([late.lateMinutes, late.earlyOutMinutes, late.expectedDeparture], [0, 30, "17:30"]);
  // Arriving after the flexible window is tardy; the day still ends 9 hours after 9:00.
  const tardy = evaluateWorkDay(flexitime, { arrival: "9:15 AM", departure: "6:00 PM" });
  assert.deepEqual([tardy.lateMinutes, tardy.earlyOutMinutes], [15, 0]);
  // Arriving before the window starts does not let the employee leave earlier.
  assert.equal(evaluateWorkDay(flexitime, { arrival: "6:00 AM", departure: "3:00 PM" }).earlyOutMinutes, 60);
});

test("evaluateAttendanceRecord reads AM/PM punches", () => {
  const record = { attendanceDate: "2026-11-02", amTimeIn: "7:00 AM", amTimeOut: "12:00 PM", pmTimeIn: "1:00 PM", pmTimeOut: "6:00 PM" };
  const result = evaluateAttendanceRecord(compressed, record);
  assert.equal(result.status, "Present");
  assert.equal(result.workedMinutes, 600);
  assert.equal(evaluateAttendanceRecord(compressed, { ...record, attendanceDate: "2026-11-06" }).status, "Rest day work");
});

test("employee override beats office schedule, which beats the default", () => {
  assert.equal(resolveOfficialTime({ systemDefault: standard }).source, "default");
  assert.equal(resolveOfficialTime({ officeSchedule: compressed, systemDefault: standard }).schedule.timeOut, "18:00");
  const resolved = resolveOfficialTime({ employeeOverride: JSON.stringify(flexitime), officeSchedule: compressed, systemDefault: standard });
  assert.equal(resolved.source, "employee");
  assert.equal(resolved.schedule.flexibleUntil, "09:00");
  assert.equal(resolveOfficialTime({ employeeOverride: "{broken", officeSchedule: compressed }).source, "office");
});

test("payroll does not deduct Fridays for a compressed-work-week employee", () => {
  const week = { payPeriodStart: "2026-11-02", payPeriodEnd: "2026-11-06", attendanceDates: ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"] };
  const compressedResult = calculatePayrollLeaveDays({ ...week, officialTime: compressed });
  assert.equal(compressedResult.workingDays, 4);
  assert.equal(compressedResult.absentDays, 0);
  const standardResult = calculatePayrollLeaveDays({ ...week, officialTime: standard });
  assert.equal(standardResult.workingDays, 5);
  assert.equal(standardResult.absentDays, 1);
});

test("attendance summary uses the official time for absences and lateness", () => {
  const records = [
    { attendanceDate: "2026-11-02", amTimeIn: "7:00 AM", pmTimeOut: "6:00 PM" },
    { attendanceDate: "2026-11-03", amTimeIn: "7:10 AM", pmTimeOut: "6:00 PM" },
    { attendanceDate: "2026-11-04", amTimeIn: "6:58 AM", pmTimeOut: "5:30 PM" },
    { attendanceDate: "2026-11-05", amTimeIn: "7:00 AM", pmTimeOut: "6:00 PM" },
    { attendanceDate: "2026-11-06", amTimeIn: "8:00 AM", pmTimeOut: "12:00 PM" }
  ];
  const summary = buildAttendanceSummary({
    userCreatedAt: null,
    records,
    monthStart: new Date(2026, 10, 2),
    rangeEnd: new Date(2026, 10, 6),
    workDays: countWorkDays(compressed, "2026-11-02", "2026-11-06"),
    officialTime: compressed
  });
  assert.equal(summary.absentDays, 0);
  assert.equal(summary.lateDays, 1);
  assert.equal(summary.onTimeDays, 3);
  assert.equal(summary.undertimeMinutes, 10 + 30);
  assert.equal(summary.undertimeDays, 2);
});

test("anomaly detection ignores rest days of a compressed week", () => {
  const attendanceDates = [];
  for (let day = 2; day <= 26; day += 1) {
    const key = `2026-11-${String(day).padStart(2, "0")}`;
    if (isWorkDay(compressed, key)) attendanceDates.push(key);
  }
  const args = { attendanceDates, analysisStartUtc: new Date("2026-11-02T00:00:00Z"), analysisEndUtc: new Date("2026-11-26T00:00:00Z") };
  assert.equal(detectAttendanceAnomaly({ ...args, workDays: compressed.workDays }).isAnomalous, false);
  assert.equal(detectAttendanceAnomaly(args).isAnomalous, true);
});

/* ---- Hours by day (weekly table: morning / afternoon / evening) ---- */

import {
  officialTimePayload,
  parseStoredOfficialTime,
  scheduleOnDate,
  requiredMinutesOn,
  uniformDays,
  weeklyTimetable
} from "../utils/officialTime.js";

const session = (from, to) => ({ in: from, out: to });
const weekdayFull = { morning: session("08:00", "12:00"), afternoon: session("13:00", "17:00"), evening: null };
const varyingWeek = [
  { morning: null, afternoon: null, evening: null }, // Sunday: rest day
  weekdayFull, weekdayFull, weekdayFull, weekdayFull, weekdayFull,
  { morning: session("08:00", "12:00"), afternoon: null, evening: null } // Saturday half day
];

test("validateOfficialTime keeps hours that differ by day and derives the workdays", () => {
  const { value, error } = validateOfficialTime({ arrangement: "custom", days: varyingWeek, graceMinutes: 5 });
  assert.equal(error, undefined);
  assert.deepEqual(value.workDays, [1, 2, 3, 4, 5, 6]);
  assert.equal(value.timeIn, "08:00");
  assert.equal(value.timeOut, "17:00");
  assert.equal(value.breakStart, "12:00");
  assert.equal(value.breakEnd, "13:00");
  assert.equal(value.days[6].morning.out, "12:00");
  assert.equal(value.days[6].afternoon, null);
  assert.equal(weeklyHours(value), 44);
  assert.equal(parseStoredOfficialTime(JSON.stringify(value)).days.length, 7);
});

test("validateOfficialTime stores the same hours every day without a weekly table", () => {
  const sameDays = Array.from({ length: 7 }, (_, day) => (day >= 1 && day <= 5 ? weekdayFull : {}));
  const { value } = validateOfficialTime({ arrangement: "standard", days: sameDays });
  assert.equal(value.days, undefined);
  assert.deepEqual(value.workDays, [1, 2, 3, 4, 5]);
  assert.deepEqual(uniformDays(value), weeklyTimetable(value));
  assert.deepEqual(weeklyTimetable(value)[1], weekdayFull);
});

test("validateOfficialTime rejects incomplete or overlapping periods", () => {
  const incomplete = varyingWeek.map((entry, day) => (day === 2 ? { ...entry, evening: { in: "18:00", out: "" } } : entry));
  assert.match(validateOfficialTime({ days: incomplete }).error, /Tuesday evening: enter both/);
  const overlap = varyingWeek.map((entry, day) => (day === 3 ? { ...entry, afternoon: session("11:00", "15:00") } : entry));
  assert.match(validateOfficialTime({ days: overlap }).error, /Wednesday: the afternoon must start after/);
  const backwards = varyingWeek.map((entry, day) => (day === 4 ? { ...entry, morning: session("12:00", "08:00") } : entry));
  assert.match(validateOfficialTime({ days: backwards }).error, /Thursday morning: time out must be later/);
  assert.match(validateOfficialTime({ days: Array.from({ length: 7 }, () => ({})) }).error, /at least one day/);
});

test("each date uses its own hours", () => {
  const { value } = validateOfficialTime({ days: varyingWeek });
  // 2026-12-05 is a Saturday, 2026-12-07 a Monday, 2026-12-06 a Sunday.
  assert.equal(requiredMinutesOn(value, "2026-12-05"), 240);
  assert.equal(requiredMinutesOn(value, "2026-12-07"), 480);
  assert.equal(requiredMinutesOn(value, "2026-12-06"), 0);
  assert.equal(scheduleOnDate(value, "2026-12-05").timeOut, "12:00");
  // Leaving at noon on Saturday is on time; on Monday it is 5 hours early.
  assert.equal(evaluateWorkDay(value, { arrival: "08:00", departure: "12:00", date: "2026-12-05" }).undertimeMinutes, 0);
  assert.equal(evaluateWorkDay(value, { arrival: "08:00", departure: "12:00", date: "2026-12-07" }).earlyOutMinutes, 300);
  const saturday = evaluateAttendanceRecord(value, { attendanceDate: "2026-12-05", amTimeIn: "08:10", amTimeOut: "12:00" });
  assert.equal(saturday.undertimeMinutes, 10);
});

test("an evening-only day and the description of a varying week", () => {
  const nightWeek = varyingWeek.map((entry, day) => (day === 5 ? { morning: null, afternoon: null, evening: session("18:00", "22:00") } : entry));
  const { value } = validateOfficialTime({ days: nightWeek });
  assert.equal(scheduleOnDate(value, "2026-12-04").timeIn, "18:00");
  assert.match(describeOfficialTime(value), /hours vary by day \(40 hrs\/week\)/);
  assert.equal(officialTimePayload({ schedule: value, source: "employee" }).days.length, 7);
});

test("flexitime ignores a weekly table", () => {
  const { value } = validateOfficialTime({ ...OFFICIAL_TIME_PRESETS.flexitime, days: varyingWeek });
  assert.equal(value.days, undefined);
  assert.equal(value.arrangement, "flexitime");
});
