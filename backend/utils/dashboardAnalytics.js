/**
 * Dashboard analytics.
 *
 * Pure aggregation over already-loaded rows so it can be unit tested without a
 * database. Every attendance figure is evaluated against each employee's own
 * official time (compressed work weeks, flexitime, office schedules), and
 * approved leave is counted as excused rather than absent.
 *
 * Absences are only counted on "data days" — dates on which at least one
 * employee in scope has a biometric record. A workday with no records at all is
 * treated as a holiday / not-yet-uploaded day instead of a mass absence.
 */
import {
  DEFAULT_OFFICIAL_TIME,
  evaluateAttendanceRecord,
  isWorkDay,
  parseClock,
  punchesOf
} from "./officialTime.js";

export const ANALYTICS_PERIODS = [7, 30, 90];
export const DEFAULT_ANALYTICS_PERIOD = 30;

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CATEGORY_KEYS = ["regular", "cos", "job_order"];
const LEAVE_TYPES = ["annual", "sick", "emergency", "maternity", "paternity", "other"];
const SALARY_GRADE_BANDS = [
  { key: "1-5", label: "SG 1–5", min: 1, max: 5 },
  { key: "6-10", label: "SG 6–10", min: 6, max: 10 },
  { key: "11-15", label: "SG 11–15", min: 11, max: 15 },
  { key: "16-20", label: "SG 16–20", min: 16, max: 20 },
  { key: "21-25", label: "SG 21–25", min: 21, max: 25 },
  { key: "26-33", label: "SG 26–33", min: 26, max: 33 }
];
// Arrival histogram: 15-minute bins from 6:00 to 10:00 plus open-ended edges.
const ARRIVAL_START = 6 * 60;
const ARRIVAL_END = 10 * 60;
const ARRIVAL_STEP = 15;

export const normalizePeriod = (value) => {
  const days = Number(value);
  return ANALYTICS_PERIODS.includes(days) ? days : DEFAULT_ANALYTICS_PERIOD;
};

export const toDateKey = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const text = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
};

export const addDays = (dateKey, amount) => {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  return new Date(date.getTime() + amount * DAY_MS).toISOString().slice(0, 10);
};

const dateRange = (start, end) => {
  const dates = [];
  for (let cursor = start; cursor <= end; cursor = addDays(cursor, 1)) dates.push(cursor);
  return dates;
};

const weekdayOf = (dateKey) => new Date(`${dateKey}T00:00:00.000Z`).getUTCDay();
const round = (value, digits = 1) => {
  const factor = 10 ** digits;
  return Math.round((Number(value) || 0) * factor) / factor;
};
const percent = (part, whole) => (whole > 0 ? round((part / whole) * 100, 1) : null);
const money = (value) => round(Number(value) || 0, 2);
const normalizeKey = (value) => String(value || "").trim().toLowerCase();

const emptyCounts = () => ({ expected: 0, present: 0, onTime: 0, late: 0, absent: 0, onLeave: 0, lateMinutes: 0, undertimeMinutes: 0 });

const addCounts = (target, source) => {
  Object.keys(target).forEach((key) => {
    target[key] += source[key] || 0;
  });
  return target;
};

/** Rates shared by every aggregate. Leave is excused, so it is left out of the attendance base. */
const withRates = (counts) => ({
  ...counts,
  undertimeHours: round(counts.undertimeMinutes / 60, 1),
  attendanceRate: percent(counts.present, counts.present + counts.absent),
  punctualityRate: percent(counts.onTime, counts.present),
  absenceRate: percent(counts.absent, counts.present + counts.absent),
  averageLateMinutes: counts.late > 0 ? round(counts.lateMinutes / counts.late, 0) : 0
});

const leaveFraction = (leave, dateKey) => {
  const start = toDateKey(leave.startDate);
  const end = toDateKey(leave.endDate);
  if (dateKey === start) return Number(leave.startDayFraction ?? 1) || 1;
  if (dateKey === end) return Number(leave.endDayFraction ?? 1) || 1;
  return 1;
};

const salaryBandOf = (grade) => {
  const value = Number(grade);
  if (!Number.isFinite(value) || value <= 0) return null;
  return SALARY_GRADE_BANDS.find((band) => value >= band.min && value <= band.max)?.key || null;
};

/**
 * @param {object} input
 * @param {Array} input.employees   [{ id, name, department, category, biometricId, schedule, salaryGrade, createdAt }]
 * @param {Array} input.records     attendance rows ({ matchedUserId, employeeBiometricId, attendanceDate, punches… })
 * @param {Array} input.leaves      leave rows ({ userId, leaveType, startDate, endDate, status, payType, … })
 * @param {Array|null} input.payroll salary rows, or null to omit the payroll section
 * @param {string} input.today      "YYYY-MM-DD"
 * @param {number} input.days       period length (7, 30 or 90)
 * @param {Array} [input.departments] department options for the filter
 */
export const computeDashboardAnalytics = ({
  employees = [],
  records = [],
  leaves = [],
  payroll = null,
  today,
  days = DEFAULT_ANALYTICS_PERIOD,
  departments = null
}) => {
  const period = normalizePeriod(days);
  const todayKey = toDateKey(today) || new Date().toISOString().slice(0, 10);

  // ---- record → employee matching -------------------------------------------------
  const byId = new Map(employees.map((employee) => [Number(employee.id), employee]));
  const byBiometric = new Map(
    employees
      .filter((employee) => String(employee.biometricId || "").trim())
      .map((employee) => [String(employee.biometricId).trim(), employee])
  );
  const recordsByEmployee = new Map(); // id -> Map(date -> record)
  const dataDays = new Set();
  let unmatchedRecords = 0;
  let latestRecordDate = null;

  records.forEach((record) => {
    const dateKey = toDateKey(record.attendanceDate);
    if (!dateKey || dateKey > todayKey) return;
    const employee = byId.get(Number(record.matchedUserId))
      || byBiometric.get(String(record.employeeBiometricId || "").trim());
    if (!employee) {
      unmatchedRecords += 1;
      return;
    }
    if (!recordsByEmployee.has(employee.id)) recordsByEmployee.set(employee.id, new Map());
    const perDay = recordsByEmployee.get(employee.id);
    if (!perDay.has(dateKey)) perDay.set(dateKey, record);
    dataDays.add(dateKey);
    if (!latestRecordDate || dateKey > latestRecordDate) latestRecordDate = dateKey;
  });

  // Analytics are anchored on the latest uploaded attendance day, so a DTR that
  // has not been uploaded yet does not show up as everybody being absent today.
  const referenceDate = latestRecordDate || todayKey;
  const periodStart = addDays(referenceDate, -(period - 1));
  const previousStart = addDays(periodStart, -period);
  const previousEnd = addDays(periodStart, -1);

  // ---- leave lookup ---------------------------------------------------------------------
  const approvedLeaves = leaves.filter((leave) => normalizeKey(leave.status || "approved") === "approved");
  const leavesByEmployee = new Map();
  approvedLeaves.forEach((leave) => {
    const id = Number(leave.userId);
    if (!byId.has(id)) return;
    if (!leavesByEmployee.has(id)) leavesByEmployee.set(id, []);
    leavesByEmployee.get(id).push(leave);
  });
  const leaveOn = (employeeId, dateKey) => (leavesByEmployee.get(employeeId) || [])
    .find((leave) => toDateKey(leave.startDate) <= dateKey && dateKey <= toDateKey(leave.endDate)) || null;

  // ---- per employee / per day evaluation ------------------------------------------
  const periodDates = dateRange(periodStart, referenceDate);
  const daily = new Map(periodDates.map((date) => [date, emptyCounts()]));
  const previous = emptyCounts();
  const totals = emptyCounts();
  const weekday = WEEKDAY_LABELS.map(() => emptyCounts());
  const arrivalBins = new Map();
  const departmentStats = new Map();
  const employeeStats = [];
  const referenceDay = { late: [], absent: [], onLeave: [] };

  const evaluateDay = (employee, dateKey) => {
    const schedule = employee.schedule || DEFAULT_OFFICIAL_TIME;
    if (!isWorkDay(schedule, dateKey) || !dataDays.has(dateKey)) return null;
    const createdAt = toDateKey(employee.createdAt);
    const record = recordsByEmployee.get(employee.id)?.get(dateKey);
    if (!record && createdAt && dateKey < createdAt) return null;

    const counts = emptyCounts();
    counts.expected = 1;
    if (record) {
      const evaluation = evaluateAttendanceRecord(schedule, record);
      counts.present = 1;
      if (evaluation.late) {
        counts.late = 1;
        counts.lateMinutes = evaluation.lateMinutes;
      } else {
        counts.onTime = 1;
      }
      counts.undertimeMinutes = evaluation.undertimeMinutes;
      return { counts, record, evaluation };
    }
    const leave = leaveOn(employee.id, dateKey);
    if (leave) {
      counts.onLeave = 1;
      return { counts, leave };
    }
    counts.absent = 1;
    return { counts };
  };

  employees.forEach((employee) => {
    const departmentKey = normalizeKey(employee.department) || "unassigned";
    if (!departmentStats.has(departmentKey)) departmentStats.set(departmentKey, { headcount: 0, ...emptyCounts() });
    const department = departmentStats.get(departmentKey);
    department.headcount += 1;
    const mine = emptyCounts();

    periodDates.forEach((dateKey) => {
      const result = evaluateDay(employee, dateKey);
      if (!result) return;
      const { counts } = result;
      addCounts(daily.get(dateKey), counts);
      addCounts(weekday[weekdayOf(dateKey)], counts);
      addCounts(mine, counts);
      Object.keys(counts).forEach((key) => { department[key] += counts[key]; });

      if (result.record) {
        const arrival = parseClock(punchesOf(result.record).arrival);
        if (arrival !== null) {
          const bin = arrival < ARRIVAL_START
            ? "early"
            : arrival >= ARRIVAL_END
              ? "late"
              : String(ARRIVAL_START + Math.floor((arrival - ARRIVAL_START) / ARRIVAL_STEP) * ARRIVAL_STEP);
          arrivalBins.set(bin, (arrivalBins.get(bin) || 0) + 1);
        }
      }

      if (dateKey === referenceDate) {
        const summary = { id: employee.id, name: employee.name, department: departmentKey };
        if (result.counts.late) {
          referenceDay.late.push({ ...summary, arrival: punchesOf(result.record).arrival, lateMinutes: result.evaluation.lateMinutes });
        } else if (result.counts.absent) {
          referenceDay.absent.push(summary);
        } else if (result.counts.onLeave) {
          referenceDay.onLeave.push({ ...summary, leaveType: result.leave.leaveType });
        }
      }
    });

    dateRange(previousStart, previousEnd).forEach((dateKey) => {
      const result = evaluateDay(employee, dateKey);
      if (result) addCounts(previous, result.counts);
    });

    addCounts(totals, mine);
    employeeStats.push({
      id: employee.id,
      name: employee.name,
      department: departmentKey,
      category: employee.category || null,
      ...withRates(mine)
    });
  });

  // ---- assemble sections --------------------------------------------------------------
  const current = withRates(totals);
  const prior = withRates(previous);
  const delta = (key) => (current[key] === null || prior[key] === null ? null : round(current[key] - prior[key], 1));
  const snapshot = withRates(daily.get(referenceDate) || emptyCounts());

  const trend = periodDates.map((date) => {
    const counts = daily.get(date);
    return {
      date,
      weekday: WEEKDAY_LABELS[weekdayOf(date)],
      hasData: dataDays.has(date),
      ...withRates(counts)
    };
  });

  const weekdayPattern = weekday
    .map((counts, index) => ({ day: index, label: WEEKDAY_LABELS[index], ...withRates(counts) }))
    .filter((row) => row.expected > 0);

  const arrivalDistribution = [
    { key: "early", label: "Before 6:00", count: arrivalBins.get("early") || 0 },
    ...Array.from({ length: (ARRIVAL_END - ARRIVAL_START) / ARRIVAL_STEP }, (_, index) => {
      const start = ARRIVAL_START + index * ARRIVAL_STEP;
      const hours = Math.floor(start / 60);
      const minutes = String(start % 60).padStart(2, "0");
      return { key: String(start), label: `${hours}:${minutes}`, start, count: arrivalBins.get(String(start)) || 0 };
    }),
    { key: "late", label: "10:00+", count: arrivalBins.get("late") || 0 }
  ];
  const arrivalTimes = trendArrivalMedian(arrivalBins);

  const departmentRows = Array.from(departmentStats.entries())
    .map(([department, stats]) => ({ department, ...withRates(stats), headcount: stats.headcount }))
    .sort((a, b) => a.department.localeCompare(b.department));

  // ---- workforce composition --------------------------------------------------------
  const byCategory = Object.fromEntries([...CATEGORY_KEYS, "unassigned"].map((key) => [key, 0]));
  const salaryBands = Object.fromEntries([...SALARY_GRADE_BANDS.map((band) => band.key), "unassigned"].map((key) => [key, 0]));
  const arrangements = {};
  let withBiometric = 0;
  employees.forEach((employee) => {
    const category = CATEGORY_KEYS.includes(employee.category) ? employee.category : "unassigned";
    byCategory[category] += 1;
    if (category !== "job_order") salaryBands[salaryBandOf(employee.salaryGrade) || "unassigned"] += 1;
    const arrangement = employee.schedule?.arrangement || "standard";
    arrangements[arrangement] = (arrangements[arrangement] || 0) + 1;
    if (String(employee.biometricId || "").trim()) withBiometric += 1;
  });

  // ---- leave analytics ----------------------------------------------------------------
  const leaveByType = Object.fromEntries(LEAVE_TYPES.map((type) => [type, 0]));
  let leaveDays = 0;
  let withoutPayDays = 0;
  approvedLeaves.forEach((leave) => {
    const employee = byId.get(Number(leave.userId));
    if (!employee) return;
    const start = toDateKey(leave.startDate);
    const end = toDateKey(leave.endDate);
    if (!start || !end || end < periodStart || start > referenceDate) return;
    const schedule = employee.schedule || DEFAULT_OFFICIAL_TIME;
    dateRange(start < periodStart ? periodStart : start, end > referenceDate ? referenceDate : end).forEach((dateKey) => {
      if (!isWorkDay(schedule, dateKey)) return;
      const fraction = leaveFraction(leave, dateKey);
      const type = LEAVE_TYPES.includes(leave.leaveType) ? leave.leaveType : "other";
      leaveByType[type] += fraction;
      leaveDays += fraction;
      if (leave.payType === "without_pay") withoutPayDays += fraction;
    });
  });
  const upcomingEnd = addDays(todayKey, 14);
  const upcoming = approvedLeaves
    .filter((leave) => byId.has(Number(leave.userId)))
    .filter((leave) => toDateKey(leave.endDate) >= todayKey && toDateKey(leave.startDate) <= upcomingEnd)
    .sort((a, b) => toDateKey(a.startDate).localeCompare(toDateKey(b.startDate)))
    .map((leave) => {
      const employee = byId.get(Number(leave.userId));
      return {
        id: leave.id ?? null,
        name: employee.name,
        department: normalizeKey(employee.department) || "unassigned",
        leaveType: leave.leaveType,
        startDate: toDateKey(leave.startDate),
        endDate: toDateKey(leave.endDate)
      };
    });
  const pendingLeaves = leaves.filter((leave) => normalizeKey(leave.status) === "pending" && byId.has(Number(leave.userId))).length;

  // ---- watchlist --------------------------------------------------------------------------
  const frequentLate = employeeStats
    .filter((row) => row.late >= 2)
    .sort((a, b) => b.late - a.late || b.lateMinutes - a.lateMinutes)
    .slice(0, 6)
    .map(({ id, name, department, late, lateMinutes, averageLateMinutes }) => ({ id, name, department, late, lateMinutes, averageLateMinutes }));
  const frequentAbsent = employeeStats
    .filter((row) => row.absent >= 2)
    .sort((a, b) => b.absent - a.absent || a.attendanceRate - b.attendanceRate)
    .slice(0, 6)
    .map(({ id, name, department, absent, expected, attendanceRate }) => ({ id, name, department, absent, expected, attendanceRate }));
  const perfectAttendance = employeeStats.filter((row) => row.expected > 0 && row.absent === 0 && row.late === 0).length;

  return {
    generatedAt: new Date().toISOString(),
    period: { days: period, start: periodStart, end: referenceDate, previousStart, previousEnd },
    referenceDate,
    today: todayKey,
    dataLag: Math.max(0, Math.round((new Date(`${todayKey}T00:00:00Z`) - new Date(`${referenceDate}T00:00:00Z`)) / DAY_MS)),
    dataDays: periodDates.filter((date) => dataDays.has(date)).length,
    departments: departments || departmentRows.map((row) => row.department),
    kpis: {
      headcount: employees.length,
      attendanceRate: current.attendanceRate,
      attendanceRateDelta: delta("attendanceRate"),
      punctualityRate: current.punctualityRate,
      punctualityRateDelta: delta("punctualityRate"),
      averageLateMinutes: current.averageLateMinutes,
      averageLateMinutesDelta: prior.late > 0 ? current.averageLateMinutes - prior.averageLateMinutes : null,
      undertimeHours: current.undertimeHours,
      undertimeHoursDelta: prior.expected > 0 ? round(current.undertimeHours - prior.undertimeHours, 1) : null,
      lateInstances: current.late,
      absences: current.absent,
      perfectAttendance
    },
    snapshot: {
      date: referenceDate,
      ...snapshot,
      late: snapshot.late,
      lateList: referenceDay.late.sort((a, b) => b.lateMinutes - a.lateMinutes).slice(0, 8),
      absentList: referenceDay.absent.slice(0, 8),
      onLeaveList: referenceDay.onLeave.slice(0, 8)
    },
    trend,
    weekdayPattern,
    arrival: { distribution: arrivalDistribution, ...arrivalTimes },
    departmentPerformance: departmentRows,
    workforce: {
      total: employees.length,
      byCategory,
      salaryBands: [...SALARY_GRADE_BANDS.map((band) => ({ key: band.key, label: band.label, count: salaryBands[band.key] })), { key: "unassigned", label: "No grade", count: salaryBands.unassigned }],
      arrangements,
      withBiometric,
      withoutBiometric: employees.length - withBiometric,
      unmatchedRecords
    },
    leave: {
      days: round(leaveDays, 1),
      withoutPayDays: round(withoutPayDays, 1),
      byType: Object.entries(leaveByType).map(([type, value]) => ({ type, days: round(value, 1) })),
      pending: pendingLeaves,
      onLeaveToday: referenceDay.onLeave.length,
      upcoming: upcoming.slice(0, 6),
      upcomingCount: upcoming.length
    },
    watchlist: { frequentLate, frequentAbsent },
    payroll: payroll ? summarizePayroll(payroll, todayKey) : null
  };
};

/** Median arrival time across the period, from the histogram bins. */
function trendArrivalMedian(bins) {
  const ordered = [];
  bins.forEach((count, key) => {
    const start = key === "early" ? ARRIVAL_START - ARRIVAL_STEP : key === "late" ? ARRIVAL_END : Number(key);
    ordered.push({ start, count });
  });
  ordered.sort((a, b) => a.start - b.start);
  const total = ordered.reduce((sum, bin) => sum + bin.count, 0);
  if (!total) return { arrivals: 0, medianArrival: null };
  let seen = 0;
  const middle = ordered.find((bin) => {
    seen += bin.count;
    return seen >= total / 2;
  });
  const minutes = Math.max(0, middle.start + ARRIVAL_STEP / 2);
  return {
    arrivals: total,
    medianArrival: `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(Math.round(minutes % 60)).padStart(2, "0")}`
  };
}

/** Monthly payroll totals for the last six months (by pay period end). */
export const summarizePayroll = (rows, todayKey) => {
  const anchor = new Date(`${todayKey}T00:00:00Z`);
  const months = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() - (5 - index), 1));
    return date.toISOString().slice(0, 7);
  });
  const empty = () => ({ gross: 0, net: 0, deductions: 0, employer: 0, gsis: 0, philhealth: 0, pagibig: 0, sss: 0, tax: 0, other: 0, records: 0, paid: 0 });
  const byMonth = new Map(months.map((month) => [month, empty()]));
  const byCategory = Object.fromEntries(CATEGORY_KEYS.map((key) => [key, 0]));
  let pendingRecords = 0;

  rows.forEach((row) => {
    const month = toDateKey(row.payPeriodEnd)?.slice(0, 7);
    if (normalizeKey(row.status) === "pending") pendingRecords += 1;
    if (!month || !byMonth.has(month)) return;
    const bucket = byMonth.get(month);
    bucket.gross += Number(row.grossSalary) || 0;
    bucket.net += Number(row.netSalary) || 0;
    bucket.deductions += Number(row.totalDeduction) || 0;
    bucket.employer += Number(row.employerContribution) || 0;
    bucket.gsis += Number(row.gsisDeduction) || 0;
    bucket.philhealth += Number(row.philhealthDeduction) || 0;
    bucket.pagibig += Number(row.pagibigDeduction) || 0;
    bucket.sss += Number(row.sssDeduction) || 0;
    bucket.tax += Number(row.taxDeduction) || 0;
    bucket.other += Number(row.otherDeduction) || 0;
    bucket.records += 1;
    if (normalizeKey(row.status) === "paid") bucket.paid += 1;
    if (month === months[months.length - 1] && CATEGORY_KEYS.includes(row.employeeCategory)) {
      byCategory[row.employeeCategory] += Number(row.grossSalary) || 0;
    }
  });

  const monthly = months.map((month) => {
    const bucket = byMonth.get(month);
    return Object.fromEntries([["month", month], ...Object.entries(bucket).map(([key, value]) => [key, key === "records" || key === "paid" ? value : money(value)])]);
  });
  const latest = [...monthly].reverse().find((row) => row.records > 0) || monthly[monthly.length - 1];

  return {
    monthly,
    latestMonth: latest.month,
    latest,
    currentMonthByCategory: Object.fromEntries(Object.entries(byCategory).map(([key, value]) => [key, money(value)])),
    pendingRecords
  };
};
