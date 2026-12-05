import test from "node:test";
import assert from "node:assert/strict";
import {
  WELLNESS_DAYS_PER_YEAR,
  buildWellnessSummary,
  isLateWellnessFiling,
  isWellnessCovered,
  validateWellnessRequest,
  wellnessDaysOf,
  earliestWellnessStart,
  validateWellnessApplication
} from "../utils/wellnessLeave.js";
import { buildCocLedger, sanitizeCocEntry } from "../utils/serviceCredits.js";
import { OFFICIAL_TIME_PRESETS } from "../utils/officialTime.js";

const standard = OFFICIAL_TIME_PRESETS.standard;
const leave = (id, startDate, endDate = startDate, extra = {}) => ({ id, startDate, endDate, startDayFraction: 1, endDayFraction: 1, status: "approved", ...extra });
const check = (request, otherLeaves = [], employeeCategory = "regular") => validateWellnessRequest({ leave: request, otherLeaves, schedule: standard, employeeCategory });

test("5 wellness leave days a year for regular employees; JO/COS not covered by default", () => {
  assert.equal(WELLNESS_DAYS_PER_YEAR, 5);
  assert.equal(isWellnessCovered("regular"), true);
  assert.equal(isWellnessCovered("cos"), false);
  assert.equal(isWellnessCovered("job_order"), false);
  assert.match(check(leave("new", "2026-12-07"), [], "job_order")[0], /contract/);
});

test("wellness days count workdays only, with half days", () => {
  // Fri Dec 4 to Mon Dec 7, 2026: the weekend is not counted.
  assert.deepEqual(wellnessDaysOf(leave(1, "2026-12-04", "2026-12-07"), standard), { days: 2, dates: ["2026-12-04", "2026-12-07"] });
  assert.equal(wellnessDaysOf(leave(1, "2026-12-04", "2026-12-04", { startDayFraction: 0.5, endDayFraction: 0.5 }), standard).days, 0.5);
});

test("the yearly summary counts approved and pending days and lapses after Dec 31", () => {
  const leaves = [
    leave(1, "2026-03-02", "2026-03-03"),
    leave(2, "2026-06-05", "2026-06-05", { status: "pending" }),
    leave(3, "2026-07-06", "2026-07-06", { status: "rejected" }),
    leave(4, "2025-12-01")
  ];
  const summary = buildWellnessSummary({ leaves, schedule: standard, year: 2026, employeeCategory: "regular", asOf: "2026-12-03" });
  assert.equal(summary.entitlement, 5);
  assert.equal(summary.used, 2);
  assert.equal(summary.pending, 1);
  assert.equal(summary.remaining, 2);
  assert.equal(summary.validUntil, "2026-12-31");
  assert.equal(summary.leaves.length, 3); // the 2025 leave is not in this year
  const later = buildWellnessSummary({ leaves, schedule: standard, year: 2026, employeeCategory: "regular", asOf: "2027-01-02" });
  assert.equal(later.remaining, 0);
  assert.equal(later.forfeited, 2);
  // Before the policy took effect there is no entitlement.
  assert.equal(buildWellnessSummary({ leaves: [], schedule: standard, year: 2025, employeeCategory: "regular" }).entitlement, 0);
  assert.equal(buildWellnessSummary({ leaves: [], schedule: standard, year: 2026, employeeCategory: "cos" }).entitlement, 0);
});

test("wellness requests: at most 3 consecutive days, 5 a year, within one calendar year", () => {
  assert.deepEqual(check(leave("new", "2026-12-07", "2026-12-09")), []);
  assert.match(check(leave("new", "2026-12-07", "2026-12-10")).join(" "), /at most 3 consecutive days/);
  // Thu–Fri plus Mon: rest days in between do not break the run.
  assert.match(check(leave("new", "2026-12-14"), [leave(1, "2026-12-10", "2026-12-11"), leave(2, "2026-12-09")]).join(" "), /4 consecutive days/);
  assert.deepEqual(check(leave("new", "2026-12-15"), [leave(1, "2026-12-10", "2026-12-11")]), []);
  // 4 days already used: only 1 left.
  const used = [leave(1, "2026-02-02", "2026-02-03"), leave(2, "2026-05-04", "2026-05-05")];
  assert.deepEqual(check(leave("new", "2026-12-07"), used), []);
  assert.match(check(leave("new", "2026-12-07", "2026-12-08"), used).join(" "), /only 1 of the 5 days is left for 2026/);
  // Rejected leaves and other years do not count.
  assert.deepEqual(check(leave("new", "2026-12-07", "2026-12-08"), [...used.map((item) => ({ ...item, status: "rejected" })), leave(3, "2025-12-01", "2025-12-03")]), []);
  assert.match(check(leave("new", "2026-12-30", "2027-01-04")).join(" "), /each year as separate leaves/);
  assert.match(check(leave("new", "2025-12-01")).join(" "), /January 1, 2026/);
  assert.match(check(leave("new", "2026-12-07", "2026-12-07", { startDayFraction: 0.25, endDayFraction: 0.25 })).join(" "), /half or whole day/);
  assert.match(check(leave("new", "2026-12-05", "2026-12-06")).join(" "), /no workdays/);
  // A rejected request is not limited.
  assert.deepEqual(check(leave("new", "2026-12-07", "2026-12-11", { status: "rejected" })), []);
  // Editing a leave does not count against itself.
  assert.deepEqual(check(leave(1, "2026-02-02", "2026-02-04"), used), []);
});

test("wellness leave filed less than 5 days ahead is flagged", () => {
  assert.equal(isLateWellnessFiling("2026-12-07", "2026-12-03"), true);
  assert.equal(isLateWellnessFiling("2026-12-08", "2026-12-03"), false);
});

test("a COC beginning balance is entered in hours, skips the monthly limit but not the 120-hour cap", () => {
  const ledger = buildCocLedger({
    entries: [
      { id: 1, workDate: "2026-10-31", dayType: "beginning_balance", hoursRendered: 100, authority: "COC cert Oct 2026" },
      { id: 2, workDate: "2026-11-07", dayType: "rest_day", hoursRendered: 8, authority: "OO-1" },
      { id: 3, workDate: "2026-11-14", dayType: "rest_day", hoursRendered: 8, authority: "OO-2" }
    ],
    schedule: standard,
    asOf: "2026-12-03"
  });
  assert.equal(ledger.lots[0].granted, 100);
  assert.equal(ledger.lots[0].carriedOver, true);
  assert.equal(ledger.grantedByMonth["2026-10"], undefined);
  assert.equal(ledger.lots[1].granted, 12);
  assert.equal(ledger.lots[2].granted, 8); // 120-hour balance cap
  assert.match(ledger.lots[2].forfeitReason, /120 hours/);
  assert.equal(ledger.balance, 120);

  assert.deepEqual(sanitizeCocEntry({ workDate: "2026-10-31", dayType: "beginning_balance", hoursRendered: 60, authority: "Leave card" }, { today: "2026-12-03" }).errors, []);
  assert.match(sanitizeCocEntry({ workDate: "2026-10-31", dayType: "beginning_balance", hoursRendered: 130, authority: "x" }).errors.join(" "), /cannot be more than 120/);
  assert.match(sanitizeCocEntry({ workDate: "2026-10-31", dayType: "beginning_balance", hoursRendered: 10 }).errors.join(" "), /Certificate of COC Earned/);
  assert.match(sanitizeCocEntry({ workDate: "2026-10-31", dayType: "workday", hoursRendered: 30, authority: "OO" }).errors.join(" "), /24 in a day/);
});

test("wellness leave applied for in the portal: at least 5 days ahead, at most 3 days", () => {
  const apply = (startDate, endDate = startDate, extra = {}) => validateWellnessApplication({ leave: { startDate, endDate, startDayFraction: 1, endDayFraction: 1, ...extra }, filedOn: "2026-12-03", schedule: standard });
  assert.equal(earliestWellnessStart("2026-12-03"), "2026-12-08");
  // Thursday Dec 3: Dec 8 (Tue) is 5 days ahead; Dec 7 is too soon.
  assert.deepEqual(apply("2026-12-08"), []);
  assert.match(apply("2026-12-07").join(" "), /at least 5 days before it starts.*earliest start date is Dec 8, 2026/);
  assert.match(apply("2026-12-03").join(" "), /at least 5 days/);
  // 3 workdays is the most per application; weekends in between do not count.
  assert.deepEqual(apply("2026-12-08", "2026-12-10"), []);
  assert.deepEqual(apply("2026-12-11", "2026-12-15"), []); // Fri, Mon, Tue
  assert.match(apply("2026-12-08", "2026-12-11").join(" "), /at most 3 days at a time; these dates have 4 workdays/);
  assert.match(apply("2026-12-10", "2026-12-08").join(" "), /valid date range/);
});
