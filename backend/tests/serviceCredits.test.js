import test from "node:test";
import assert from "node:assert/strict";
import {
  COC_BALANCE_CAP,
  COC_MONTHLY_CAP,
  buildCocLedger,
  cocBalanceOn,
  cocCreditHours,
  cocExpiry,
  ctoUsage,
  hoursPerDayOf,
  isCocCovered,
  sanitizeCocEntry,
  suggestCocFromAttendance,
  suggestedDayType,
  validateCtoRequest,
  sanitizeServiceCreditRange,
  serviceDaysBetween,
  normalizeServiceCreditSettings,
  isRangeEntry,
  chargesServiceCredits,
  validateChargedLeaveRequest
} from "../utils/serviceCredits.js";
import { OFFICIAL_TIME_PRESETS } from "../utils/officialTime.js";

const standard = OFFICIAL_TIME_PRESETS.standard;
const compressed = OFFICIAL_TIME_PRESETS.compressed;
const entry = (id, workDate, hoursRendered, dayType = "workday") => ({ id, workDate, hoursRendered, dayType, authority: `OO-${id}` });
const cto = (id, startDate, endDate = startDate, extra = {}) => ({ id, startDate, endDate, startDayFraction: 1, endDayFraction: 1, status: "approved", ...extra });

test("COC is 1.0× on workdays and 1.5× on weekends, days off and holidays", () => {
  assert.equal(cocCreditHours(3, "workday"), 3);
  assert.equal(cocCreditHours(8, "rest_day"), 12);
  assert.equal(cocCreditHours(5, "holiday"), 7.5);
  assert.equal(suggestedDayType(standard, "2026-11-07"), "rest_day"); // Saturday
  assert.equal(suggestedDayType(standard, "2026-11-06"), "workday");
  assert.equal(suggestedDayType(compressed, "2026-11-06"), "rest_day"); // Friday off in a Mon–Thu week
});

test("only regular employees are covered; COC lapses at the end of the next year", () => {
  assert.equal(isCocCovered("regular"), true);
  assert.equal(isCocCovered("cos"), false);
  assert.equal(isCocCovered("job_order"), false);
  assert.equal(cocExpiry("2026-03-15"), "2027-12-31");
});

test("monthly 40-hour and 120-hour balance limits forfeit the excess", () => {
  // 4 Saturdays of 8 h = 12 h each → 48 h in one month: only 40 granted.
  const nov = ["2026-11-07", "2026-11-14", "2026-11-21", "2026-11-28"].map((date, index) => entry(index + 1, date, 8, "rest_day"));
  const ledger = buildCocLedger({ entries: nov, schedule: standard, asOf: "2026-12-01" });
  assert.equal(ledger.earned, COC_MONTHLY_CAP);
  assert.equal(ledger.forfeited, 8);
  assert.match(ledger.lots[3].forfeitReason, /40 hours/);

  // 40 h a month for 4 months → balance stops at 120.
  const months = ["2026-01-10", "2026-02-10", "2026-03-10", "2026-04-10"].map((date, index) => entry(index + 1, date, 40));
  const capped = buildCocLedger({ entries: months, schedule: standard, asOf: "2026-05-01" });
  assert.equal(capped.balance, COC_BALANCE_CAP);
  assert.equal(capped.lots[3].granted, 0);
  assert.match(capped.lots[3].forfeitReason, /120 hours/);
});

test("CTO uses the oldest COC first and unused COC lapses after the next year", () => {
  const entries = [entry(1, "2025-06-02", 8), entry(2, "2026-02-02", 8)];
  const ledger = buildCocLedger({ entries, ctoLeaves: [cto(9, "2026-03-02")], schedule: standard, asOf: "2026-03-31" });
  assert.equal(ledger.used, 8);
  assert.equal(ledger.lots[0].used, 8); // the 2025 lot (expires 2026-12-31) goes first
  assert.equal(ledger.balance, 8);
  assert.equal(ledger.expiringThisYear, 0);

  const later = buildCocLedger({ entries, schedule: standard, asOf: "2027-01-01" });
  assert.equal(later.expired, 8); // the 2025 lot lapsed after Dec 31, 2026
  assert.equal(later.balance, 8);
  assert.equal(buildCocLedger({ entries, schedule: standard, asOf: "2026-06-01" }).expiringThisYear, 8);
});

test("a CTO day is the employee's official hours; rest days in the range are skipped", () => {
  assert.equal(hoursPerDayOf(standard), 8);
  assert.equal(hoursPerDayOf(compressed), 10);
  assert.deepEqual(ctoUsage(cto(1, "2026-11-06", "2026-11-09"), standard), { days: 2, hours: 16 }); // Fri + Mon
  assert.deepEqual(ctoUsage(cto(1, "2026-11-10", "2026-11-10", { startDayFraction: 0.5, endDayFraction: 0.5 }), standard), { days: 0.5, hours: 4 });
  assert.deepEqual(ctoUsage(cto(1, "2026-11-09"), compressed), { days: 1, hours: 10 });
});

test("CTO requests: coverage, half/whole days, 5 consecutive days and enough COC", () => {
  const entries = [entry(1, "2026-10-03", 8, "rest_day"), entry(2, "2026-10-10", 8, "rest_day")]; // 24 h
  const ok = validateCtoRequest({ leave: cto(null, "2026-11-09", "2026-11-11"), entries, schedule: standard, employeeCategory: "regular" });
  assert.deepEqual(ok, []);

  assert.match(validateCtoRequest({ leave: cto(null, "2026-11-09"), entries, schedule: standard, employeeCategory: "job_order" })[0], /not covered/);
  assert.match(validateCtoRequest({ leave: cto(null, "2026-11-09", "2026-11-09", { startDayFraction: 0.25, endDayFraction: 0.25 }), entries, schedule: standard, employeeCategory: "regular" }).join(" "), /blocks of 4 or 8 hours/);
  assert.match(validateCtoRequest({ leave: cto(null, "2026-11-09", "2026-11-16"), entries, schedule: standard, employeeCategory: "regular" }).join(" "), /at most 5 consecutive/);
  const tooMuch = validateCtoRequest({ leave: cto(null, "2026-11-09", "2026-11-12"), entries, schedule: standard, employeeCategory: "regular" });
  assert.match(tooMuch.join(" "), /needs 4 days \(32 h\) but only 3 days \(24 h\)/);

  // COC earned after the CTO date cannot pay for it.
  const early = validateCtoRequest({ leave: cto(null, "2026-10-01"), entries, schedule: standard, employeeCategory: "regular" });
  assert.match(early.join(" "), /Not enough service credits/);

  // A later CTO already booked keeps its hours: a new earlier one cannot take them.
  const booked = [cto(5, "2026-11-23", "2026-11-25")]; // 24 h
  assert.match(validateCtoRequest({ leave: cto(null, "2026-11-16"), entries, otherCtoLeaves: booked, schedule: standard, employeeCategory: "regular" }).join(" "), /Not enough service credits/);
  // A rejected request is not checked against the balance.
  assert.deepEqual(validateCtoRequest({ leave: cto(null, "2026-11-16", "2026-11-16", { status: "rejected" }), entries, otherCtoLeaves: booked, schedule: standard, employeeCategory: "regular" }), []);
  assert.equal(cocBalanceOn({ entries, ctoLeaves: booked, schedule: standard, date: "2026-11-30" }), 0);
});

test("COC entries need a past date, a day type, hours and an office order", () => {
  const good = sanitizeCocEntry({ workDate: "2026-11-07", dayType: "rest_day", hoursRendered: "6.5", authority: " OO 2026-114 ", activity: "Flood relief" }, { today: "2026-12-03" });
  assert.deepEqual(good.errors, []);
  assert.deepEqual(good.value, { workDate: "2026-11-07", dayType: "rest_day", hoursRendered: 6.5, authority: "OO 2026-114", activity: "Flood relief" });

  const bad = sanitizeCocEntry({ workDate: "2026-12-25", dayType: "overtime", hoursRendered: 30, authority: "" }, { today: "2026-12-03" });
  assert.equal(bad.errors.length, 4);
  assert.match(bad.errors.join(" "), /already rendered/);
  assert.match(bad.errors.join(" "), /prior authority/);
});

test("DTR suggestions: rest-day work and time after the expected departure", () => {
  const records = [
    { attendanceDate: "2026-11-07", amTimeIn: "08:00", amTimeOut: "12:00", pmTimeIn: "13:00", pmTimeOut: "17:10" }, // Saturday
    { attendanceDate: "2026-11-09", amTimeIn: "08:00", amTimeOut: "12:00", pmTimeIn: "13:00", pmTimeOut: "19:45" }, // 2.5 h after 5 PM
    { attendanceDate: "2026-11-10", amTimeIn: "08:20", amTimeOut: "12:00", pmTimeIn: "13:00", pmTimeOut: "18:05" }, // late, 1 h after
    { attendanceDate: "2026-11-11", amTimeIn: "08:00", amTimeOut: "12:00", pmTimeIn: "13:00", pmTimeOut: "17:20" }, // < 30 min
    { attendanceDate: "2026-11-12", amTimeIn: "08:00", amTimeOut: "12:00", pmTimeIn: "13:00", pmTimeOut: "20:00" } // already recorded
  ];
  const suggestions = suggestCocFromAttendance({ records, schedule: standard, recordedDates: ["2026-11-12"] });
  assert.deepEqual(suggestions.map((item) => [item.workDate, item.dayType, item.hoursRendered]), [
    ["2026-11-07", "rest_day", 8],
    ["2026-11-09", "workday", 2.5],
    ["2026-11-10", "workday", 1]
  ]);
  assert.match(suggestions[2].note, /late 20 min/);
});

test("service credits by date range: days are computed and details are required", () => {
  assert.equal(serviceDaysBetween("2026-11-07", "2026-11-08"), 2);
  assert.equal(serviceDaysBetween("2026-11-30", "2026-12-01"), 2);
  assert.equal(serviceDaysBetween("2026-11-08", "2026-11-07"), 0);
  const ok = sanitizeServiceCreditRange({ startDate: "2026-11-07", endDate: "2026-11-09", details: "Election duty, OO 2026-130" }, { today: "2026-12-03" });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.value, { workDate: "2026-11-07", endDate: "2026-11-09", days: 3, details: "Election duty, OO 2026-130", authority: "" });
  assert.equal(sanitizeServiceCreditRange({ startDate: "2026-11-07", details: "x" }).value.days, 1);
  assert.match(sanitizeServiceCreditRange({ startDate: "2026-11-07", endDate: "2026-11-09" }).errors.join(" "), /details/);
  assert.match(sanitizeServiceCreditRange({ startDate: "2026-11-09", endDate: "2026-11-07", details: "x" }).errors.join(" "), /before the start/);
  assert.match(sanitizeServiceCreditRange({ startDate: "2026-12-01", endDate: "2026-12-05", details: "x" }, { today: "2026-12-03" }).errors.join(" "), /already rendered/);
  assert.match(sanitizeServiceCreditRange({ startDate: "2026-10-01", endDate: "2026-11-15", details: "x" }).errors.join(" "), /at most 31 days/);
  // A 2-day entry is 16 hours of credit for an 8-hour official day.
  const ledger = buildCocLedger({ entries: [{ id: 1, workDate: "2026-11-07", endDate: "2026-11-08", days: 2, dayType: "service_days", hoursRendered: 16 }], schedule: standard });
  assert.equal(ledger.lots[0].granted, 16);
  assert.equal(ledger.lots[0].endDate, "2026-11-08");
  assert.equal(ledger.lots[0].days, 2);
});

test("the service credit entry method setting defaults to date range", () => {
  assert.deepEqual(normalizeServiceCreditSettings(null), { entryMethod: "date_range" });
  assert.deepEqual(normalizeServiceCreditSettings({ entryMethod: "overtime_hours" }), { entryMethod: "overtime_hours" });
  assert.deepEqual(normalizeServiceCreditSettings({ entryMethod: "toString" }), { entryMethod: "date_range" });
  assert.equal(isRangeEntry({ dayType: "service_days" }), true);
  assert.equal(isRangeEntry({ dayType: "rest_day" }), false);
});

test("leave with pay (vacation, sick, emergency, other) uses service credits; wellness, maternity, paternity and without pay do not", () => {
  assert.equal(chargesServiceCredits({ leaveType: "cto" }), true);
  assert.equal(chargesServiceCredits({ leaveType: "annual", payType: "with_pay" }), true);
  assert.equal(chargesServiceCredits({ leaveType: "sick" }), true);
  assert.equal(chargesServiceCredits({ leaveType: "annual", payType: "without_pay" }), false);
  assert.equal(chargesServiceCredits({ leaveType: "wellness", payType: "with_pay" }), false);
  assert.equal(chargesServiceCredits({ leaveType: "maternity", payType: "with_pay" }), false);
  assert.equal(chargesServiceCredits({ leaveType: "paternity", payType: "with_pay" }), false);
});

test("leave with pay is checked against the service credit balance and draws from it", () => {
  const entries = [{ id: 1, workDate: "2026-11-07", endDate: "2026-11-08", days: 2, dayType: "service_days", hoursRendered: 16 }];
  const vl = (id, startDate, endDate = startDate, extra = {}) => ({ id, leaveType: "annual", payType: "with_pay", startDate, endDate, startDayFraction: 1, endDayFraction: 1, status: "approved", ...extra });
  const check = (leave, otherLeaves = [], employeeCategory = "regular") => validateChargedLeaveRequest({ leave, entries, otherLeaves, schedule: standard, employeeCategory });
  // 2 days of credits: a 2-day vacation leave is fine, 3 days is not.
  assert.deepEqual(check(vl("new", "2026-12-07", "2026-12-08")), []);
  assert.match(check(vl("new", "2026-12-07", "2026-12-09")).join(" "), /needs 3 days \(24 h\) but only 2 days \(16 h\) are available.*without pay/);
  // Other leaves (CTO or with pay) share the same balance.
  assert.match(check(vl("new", "2026-12-14"), [vl(9, "2026-12-07", "2026-12-08")]).join(" "), /only 0 days \(0 h\) are available/);
  assert.deepEqual(check(vl("new", "2026-12-14", "2026-12-14", { startDayFraction: 0.5, endDayFraction: 0.5 }), [vl(9, "2026-12-07")]), []);
  // Credits earned after the leave date do not count.
  assert.match(check(vl("new", "2026-11-05")).join(" "), /Not enough service credits/);
  // Without pay, rejected, wellness: no check.
  assert.deepEqual(check(vl("new", "2026-12-07", "2026-12-11", { payType: "without_pay" })), []);
  assert.deepEqual(check(vl("new", "2026-12-07", "2026-12-11", { status: "rejected" })), []);
  assert.deepEqual(check({ ...vl("new", "2026-12-07", "2026-12-11"), leaveType: "wellness" }), []);
  // JO/COS have no service credits.
  assert.match(check(vl("new", "2026-12-07"), [], "cos").join(" "), /job order and contract of service.*without pay/);
  // The ledger draws them like CTO.
  const ledger = buildCocLedger({ entries, ctoLeaves: [vl(9, "2026-12-07"), { ...vl(10, "2026-12-08"), leaveType: "cto" }], schedule: standard });
  assert.equal(ledger.balance, 0);
  assert.deepEqual(ledger.usages.map((usage) => [usage.leaveType, usage.hours]), [["annual", 8], ["cto", 8]]);
});
