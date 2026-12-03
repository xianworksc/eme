import test from "node:test";
import assert from "node:assert/strict";
import { computeDashboardAnalytics, normalizePeriod, summarizePayroll } from "../utils/dashboardAnalytics.js";
import { OFFICIAL_TIME_PRESETS, DEFAULT_OFFICIAL_TIME } from "../utils/officialTime.js";

// 2026-11-02 is a Monday; the week runs Mon 2 → Fri 6.
const standard = { ...DEFAULT_OFFICIAL_TIME };
const compressed = { ...OFFICIAL_TIME_PRESETS.compressed }; // Mon–Thu

const punch = (attendanceDate, amTimeIn, pmTimeOut = "17:00") => ({ attendanceDate, amTimeIn, amTimeOut: "12:00", pmTimeIn: "13:00", pmTimeOut });

const build = (overrides = {}) => computeDashboardAnalytics({
  today: "2026-11-06",
  days: 7,
  employees: [
    { id: 1, name: "Ana", department: "hrmo", category: "regular", biometricId: "101", salaryGrade: 11, schedule: standard },
    { id: 2, name: "Ben", department: "mswdo", category: "cos", biometricId: "102", salaryGrade: 4, schedule: compressed },
    { id: 3, name: "Cora", department: "hrmo", category: "job_order", biometricId: null, schedule: standard }
  ],
  records: [
    // Ana: on time Mon–Thu, late Fri.
    ...["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"].map((date) => ({ ...punch(date, "07:55"), matchedUserId: 1 })),
    { ...punch("2026-11-06", "08:40"), matchedUserId: 1 },
    // Ben (compressed, 7:00–6:00): matched by biometric id, Mon–Thu present, Friday is a rest day.
    ...["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"].map((date) => ({ ...punch(date, "06:58", "18:00"), employeeBiometricId: "102" })),
    // Unknown biometric id.
    { ...punch("2026-11-04", "08:00"), employeeBiometricId: "999" }
  ],
  leaves: [
    { id: 7, userId: 3, leaveType: "sick", startDate: "2026-11-05", endDate: "2026-11-06", status: "approved", payType: "with_pay" },
    { id: 8, userId: 3, leaveType: "annual", startDate: "2026-11-16", endDate: "2026-11-17", status: "approved" },
    { id: 9, userId: 1, leaveType: "annual", startDate: "2026-11-20", endDate: "2026-11-20", status: "pending" }
  ],
  ...overrides
});

test("normalizePeriod only accepts 7, 30 or 90 days", () => {
  assert.equal(normalizePeriod("7"), 7);
  assert.equal(normalizePeriod(90), 90);
  assert.equal(normalizePeriod("365"), 30);
  assert.equal(normalizePeriod(undefined), 30);
});

test("attendance is evaluated per official time; leave is excused, rest days are not absences", () => {
  const result = build();
  assert.equal(result.referenceDate, "2026-11-06");
  assert.equal(result.period.start, "2026-10-31");

  // Expected days: Ana 5, Ben 4 (Mon–Thu), Cora 5 (3 absent + 2 leave).
  assert.equal(result.kpis.headcount, 3);
  assert.equal(result.kpis.absences, 3);
  assert.equal(result.kpis.lateInstances, 1);
  const present = 5 + 4;
  assert.equal(result.kpis.attendanceRate, Math.round((present / (present + 3)) * 1000) / 10);
  assert.equal(result.kpis.punctualityRate, Math.round((8 / 9) * 1000) / 10);
  assert.equal(result.kpis.averageLateMinutes, 40);

  // Friday snapshot: Ana late, Ben resting (not expected), Cora on leave.
  assert.equal(result.snapshot.expected, 2);
  assert.equal(result.snapshot.late, 1);
  assert.equal(result.snapshot.onLeave, 1);
  assert.equal(result.snapshot.absent, 0);
  assert.deepEqual(result.snapshot.lateList.map((row) => [row.name, row.lateMinutes]), [["Ana", 40]]);

  assert.equal(result.workforce.unmatchedRecords, 1);
  assert.equal(result.leave.days, 2);
  assert.equal(result.leave.pending, 1);
  assert.equal(result.leave.byType.find((row) => row.type === "sick").days, 2);
});

test("days without any uploaded record are not counted as absences", () => {
  const result = build();
  const weekend = result.trend.filter((day) => day.date === "2026-10-31" || day.date === "2026-11-01");
  weekend.forEach((day) => assert.equal(day.expected, 0));
  assert.equal(result.dataDays, 5);

  // A Wednesday with no uploads at all (e.g. a holiday) is skipped for everyone.
  const holiday = build();
  const withoutWednesday = build({
    records: [punch("2026-11-02", "07:50"), punch("2026-11-03", "07:50"), punch("2026-11-05", "07:50"), punch("2026-11-06", "07:50")]
      .map((record) => ({ ...record, matchedUserId: 1 }))
  });
  assert.equal(withoutWednesday.trend.find((day) => day.date === "2026-11-04").expected, 0);
  assert.equal(withoutWednesday.trend.find((day) => day.date === "2026-11-04").hasData, false);
  assert.equal(holiday.trend.find((day) => day.date === "2026-11-04").expected, 3);
});

test("department, weekday and workforce breakdowns", () => {
  const result = build();
  const hrmo = result.departmentPerformance.find((row) => row.department === "hrmo");
  assert.equal(hrmo.headcount, 2);
  assert.equal(hrmo.absent, 3);
  assert.equal(hrmo.onLeave, 2);
  assert.equal(result.departmentPerformance.find((row) => row.department === "mswdo").attendanceRate, 100);

  assert.ok(!result.weekdayPattern.some((row) => row.label === "Sat" || row.label === "Sun"));
  assert.deepEqual(result.workforce.byCategory, { regular: 1, cos: 1, job_order: 1, unassigned: 0 });
  assert.equal(result.workforce.salaryBands.find((band) => band.key === "11-15").count, 1);
  assert.equal(result.workforce.salaryBands.find((band) => band.key === "1-5").count, 1);
  assert.equal(result.workforce.arrangements.compressed, 1);
  assert.equal(result.workforce.withoutBiometric, 1);

  const arrivals = result.arrival.distribution.reduce((sum, bin) => sum + bin.count, 0);
  assert.equal(arrivals, 9);
  assert.equal(result.leave.upcomingCount, 2);
});

test("the period is anchored on the latest uploaded day and compared with the previous period", () => {
  const result = build({ today: "2026-11-20" });
  assert.equal(result.referenceDate, "2026-11-06");
  assert.equal(result.dataLag, 14);
  assert.equal(result.kpis.attendanceRateDelta, null); // no data in the previous week
});

test("payroll summary groups six months by pay period end", () => {
  const summary = summarizePayroll([
    { payPeriodEnd: "2026-11-15", grossSalary: "30000", netSalary: "25000", totalDeduction: "5000", gsisDeduction: "2700", employeeCategory: "regular", status: "paid" },
    { payPeriodEnd: "2026-11-30", grossSalary: "10000", netSalary: "9000", totalDeduction: "1000", employeeCategory: "cos", status: "pending" },
    { payPeriodEnd: "2026-01-31", grossSalary: "99999", netSalary: "1", totalDeduction: "0", status: "paid" }
  ], "2026-11-20");
  assert.equal(summary.monthly.length, 6);
  assert.equal(summary.monthly[0].month, "2026-06");
  assert.equal(summary.latestMonth, "2026-11");
  assert.equal(summary.latest.gross, 40000);
  assert.equal(summary.latest.gsis, 2700);
  assert.equal(summary.latest.paid, 1);
  assert.equal(summary.pendingRecords, 1);
  assert.deepEqual(summary.currentMonthByCategory, { regular: 30000, cos: 10000, job_order: 0 });
});
