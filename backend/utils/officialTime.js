/**
 * Official time (work schedule) for government employees.
 *
 * Supports the flexible work arrangements in CSC MC No. 6, s. 2022:
 *   - standard:   Monday–Friday, 8:00 AM – 5:00 PM (8 hours, 1-hour break)
 *   - compressed: Compressed Work Week — 40 hours in 4 days
 *                 (e.g. Monday–Thursday, 7:00 AM – 6:00 PM, 10 hours/day)
 *   - flexitime:  arrive anytime within a window (e.g. 7:00–9:00 AM) and
 *                 render the required hours (8) before leaving
 *   - custom:     any days/hours set by HR
 *
 * A schedule decides which days are workdays (so a 4-day employee is not
 * marked absent on Fridays), when an arrival is late, and how much
 * undertime a day has.
 *
 * The same hours apply to every workday (timeIn/timeOut/break), unless the
 * schedule has `days`: the morning, afternoon and evening hours of each day
 * of the week (index 0 = Sunday … 6 = Saturday), e.g.
 *   days[6] = { morning: { in: "08:00", out: "12:00" }, afternoon: null, evening: null }
 * A day without hours is a rest day. timeIn/timeOut/break then describe the
 * first workday of the week, and every function that takes a date uses that
 * day's own hours.
 */

export const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const ARRANGEMENTS = ["standard", "compressed", "flexitime", "custom"];

export const OFFICIAL_TIME_PRESETS = {
  standard: {
    arrangement: "standard",
    label: "Regular (Mon–Fri, 8:00 AM – 5:00 PM)",
    workDays: [1, 2, 3, 4, 5],
    timeIn: "08:00",
    timeOut: "17:00",
    breakStart: "12:00",
    breakEnd: "13:00",
    flexibleUntil: null,
    graceMinutes: 0
  },
  compressed: {
    arrangement: "compressed",
    label: "Compressed work week (Mon–Thu, 7:00 AM – 6:00 PM)",
    workDays: [1, 2, 3, 4],
    timeIn: "07:00",
    timeOut: "18:00",
    breakStart: "12:00",
    breakEnd: "13:00",
    flexibleUntil: null,
    graceMinutes: 0
  },
  flexitime: {
    arrangement: "flexitime",
    label: "Flexitime (arrive 7:00–9:00 AM, 8 hours a day)",
    workDays: [1, 2, 3, 4, 5],
    timeIn: "07:00",
    timeOut: "16:00",
    breakStart: "12:00",
    breakEnd: "13:00",
    flexibleUntil: "09:00",
    graceMinutes: 0
  }
};

export const DEFAULT_OFFICIAL_TIME = Object.freeze({ ...OFFICIAL_TIME_PRESETS.standard });

export const DAY_PERIODS = ["morning", "afternoon", "evening"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
// Monday first, as on the weekly table.
const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

/**
 * "07:30", "7:30 AM", "07:30:00", "13:05 PM" → minutes after midnight, or
 * null. Matches the leniency of the biometric punch parser.
 */
export const parseClock = (value) => {
  if (value === null || value === undefined) return null;
  const match = String(value).trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = String(match[3] || "").toUpperCase();
  if (hours > 23 || minutes > 59) return null;
  if (meridiem === "AM" && hours === 12) hours = 0;
  else if (meridiem === "PM" && hours < 12) hours += 12;
  return hours * 60 + minutes;
};

export const toClock = (minutes) => {
  if (!Number.isFinite(minutes)) return null;
  const value = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
};

export const formatClock12 = (value) => {
  const minutes = typeof value === "number" ? value : parseClock(value);
  if (!Number.isFinite(minutes)) return "";
  const hours24 = Math.floor(minutes / 60) % 24;
  const meridiem = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(minutes % 60).padStart(2, "0")} ${meridiem}`;
};

const breakMinutesOf = (schedule) => {
  const start = parseClock(schedule.breakStart);
  const end = parseClock(schedule.breakEnd);
  return start !== null && end !== null && end > start ? end - start : 0;
};

/** Working periods of one day of `days`, as [{ start, end }] in minutes. */
const sessionsOfEntry = (entry) => DAY_PERIODS
  .map((period) => entry?.[period])
  .filter((session) => session && parseClock(session.in) !== null && parseClock(session.out) !== null)
  .map((session) => ({ start: parseClock(session.in), end: parseClock(session.out) }));

const minutesOfSessions = (sessions) => sessions.reduce((total, session) => total + Math.max(0, session.end - session.start), 0);

const emptyDay = () => ({ morning: null, afternoon: null, evening: null });

/**
 * The morning/afternoon/evening hours of every day that the uniform fields
 * describe: with a break, morning = time in → break and afternoon = break →
 * time out; without one, a single period by the time of day it starts.
 */
export const uniformDays = (schedule) => Array.from({ length: 7 }, (_, day) => {
  const entry = emptyDay();
  if (!(schedule?.workDays || []).includes(day) || !schedule.timeIn || !schedule.timeOut) return entry;
  if (schedule.breakStart && schedule.breakEnd) {
    entry.morning = { in: schedule.timeIn, out: schedule.breakStart };
    entry.afternoon = { in: schedule.breakEnd, out: schedule.timeOut };
    return entry;
  }
  const start = parseClock(schedule.timeIn);
  entry[start < 12 * 60 ? "morning" : start < 18 * 60 ? "afternoon" : "evening"] = { in: schedule.timeIn, out: schedule.timeOut };
  return entry;
});

/** Morning/afternoon/evening hours of every day of the week (for display). */
export const weeklyTimetable = (schedule) => (Array.isArray(schedule?.days) ? schedule.days : uniformDays(schedule));

/**
 * Checks the hours of each day. Each period needs both times, ends after it
 * starts, and starts after the earlier period ends (no overnight periods).
 * Returns { days } or { error }.
 */
const validateDays = (rawDays) => {
  const list = Array.isArray(rawDays) ? rawDays : Array.from({ length: 7 }, (_, day) => rawDays?.[day] ?? rawDays?.[String(day)]);
  if (list.length !== 7) return { error: "Give the hours of all 7 days of the week." };
  const days = [];
  for (let day = 0; day < 7; day += 1) {
    const entry = list[day] || {};
    const normalized = emptyDay();
    let previousEnd = null;
    let total = 0;
    for (const period of DAY_PERIODS) {
      const raw = entry[period] || {};
      const inText = String(raw.in ?? raw.timeIn ?? "").trim();
      const outText = String(raw.out ?? raw.timeOut ?? "").trim();
      if (!inText && !outText) continue;
      const start = parseClock(inText);
      const end = parseClock(outText);
      if (start === null || end === null) return { error: `${DAY_NAMES[day]} ${period}: enter both a time in and a time out.` };
      if (end <= start) return { error: `${DAY_NAMES[day]} ${period}: time out must be later than time in.` };
      if (previousEnd !== null && start < previousEnd) return { error: `${DAY_NAMES[day]}: the ${period} must start after the earlier period ends.` };
      previousEnd = end;
      total += end - start;
      normalized[period] = { in: toClock(start), out: toClock(end) };
    }
    if (total > 16 * 60) return { error: `${DAY_NAMES[day]}: a workday cannot exceed 16 hours.` };
    days.push(normalized);
  }
  return { days };
};

/** Minutes of work required per workday (time out − time in − break). */
export const requiredMinutesPerDay = (schedule) => {
  // One day's own periods (see scheduleOnDate).
  if (Array.isArray(schedule?.daySessions)) return minutesOfSessions(schedule.daySessions);
  // Hours that differ by day: the average workday.
  if (Array.isArray(schedule?.days)) {
    const workDays = schedule.workDays || [];
    if (!workDays.length) return 0;
    const total = workDays.reduce((sum, day) => sum + minutesOfSessions(sessionsOfEntry(schedule.days[day])), 0);
    return Math.round(total / workDays.length);
  }
  const timeIn = parseClock(schedule?.timeIn);
  const timeOut = parseClock(schedule?.timeOut);
  if (timeIn === null || timeOut === null) return 0;
  return Math.max(0, timeOut - timeIn - breakMinutesOf(schedule));
};

/**
 * Validates and normalizes a schedule. Returns { value } or { error }.
 */
export const validateOfficialTime = (raw) => {
  if (!raw || typeof raw !== "object") return { error: "Official time is required." };

  const arrangement = ARRANGEMENTS.includes(raw.arrangement) ? raw.arrangement : "custom";

  // Hours set day by day (not for flexitime, whose arrival window is the same every day).
  if (raw.days && arrangement !== "flexitime") {
    const { days, error } = validateDays(raw.days);
    if (error) return { error };
    const workDays = days.map((entry, day) => (sessionsOfEntry(entry).length ? day : null)).filter((day) => day !== null);
    if (workDays.length === 0) return { error: "Set the hours of at least one day." };
    const graceValue = Number(raw.graceMinutes ?? 0);
    if (!Number.isFinite(graceValue) || graceValue < 0 || graceValue > 60) {
      return { error: "Grace period must be between 0 and 60 minutes." };
    }
    const sessions = sessionsOfEntry(days[WEEK_ORDER.find((day) => workDays.includes(day))]);
    const derived = {
      arrangement,
      workDays,
      timeIn: toClock(sessions[0].start),
      timeOut: toClock(sessions[sessions.length - 1].end),
      breakStart: sessions.length > 1 ? toClock(sessions[0].end) : null,
      breakEnd: sessions.length > 1 ? toClock(sessions[1].start) : null,
      flexibleUntil: null,
      graceMinutes: Math.round(graceValue)
    };
    // Every day the same: store it the simple way.
    const sameEveryDay = JSON.stringify(uniformDays(derived)) === JSON.stringify(days);
    return { value: sameEveryDay ? derived : { ...derived, days } };
  }

  const workDays = Array.isArray(raw.workDays)
    ? [...new Set(raw.workDays.map(Number))].filter((day) => Number.isInteger(day) && day >= 0 && day <= 6).sort((a, b) => a - b)
    : [];
  if (workDays.length === 0) return { error: "Choose at least one workday." };

  const timeIn = parseClock(raw.timeIn);
  const timeOut = parseClock(raw.timeOut);
  if (timeIn === null || timeOut === null) return { error: "Time in and time out must be valid times." };
  if (timeOut <= timeIn) return { error: "Time out must be later than time in." };

  const hasBreak = raw.breakStart && raw.breakEnd;
  const breakStart = hasBreak ? parseClock(raw.breakStart) : null;
  const breakEnd = hasBreak ? parseClock(raw.breakEnd) : null;
  if (hasBreak && (breakStart === null || breakEnd === null || breakEnd <= breakStart)) {
    return { error: "Break end must be later than break start." };
  }
  if (hasBreak && (breakStart < timeIn || breakEnd > timeOut)) {
    return { error: "The break must fall between time in and time out." };
  }

  let flexibleUntil = null;
  if (raw.flexibleUntil) {
    flexibleUntil = parseClock(raw.flexibleUntil);
    if (flexibleUntil === null || flexibleUntil < timeIn) {
      return { error: "Latest arrival must be a valid time on or after the earliest time in." };
    }
    if (hasBreak && flexibleUntil >= breakStart) {
      return { error: "Latest arrival must be before the break." };
    }
  }
  if (arrangement === "flexitime" && flexibleUntil === null) {
    return { error: "Flexitime needs a latest arrival time." };
  }

  const grace = Number(raw.graceMinutes ?? 0);
  if (!Number.isFinite(grace) || grace < 0 || grace > 60) {
    return { error: "Grace period must be between 0 and 60 minutes." };
  }

  const value = {
    arrangement,
    workDays,
    timeIn: toClock(timeIn),
    timeOut: toClock(timeOut),
    breakStart: hasBreak ? toClock(breakStart) : null,
    breakEnd: hasBreak ? toClock(breakEnd) : null,
    flexibleUntil: flexibleUntil === null ? null : toClock(flexibleUntil),
    graceMinutes: Math.round(grace)
  };

  if (requiredMinutesPerDay(value) <= 0) return { error: "The schedule must include working hours." };
  if (requiredMinutesPerDay(value) > 16 * 60) return { error: "A workday cannot exceed 16 hours." };

  return { value };
};

/** Lenient parse used when reading stored JSON; falls back to null. */
export const parseStoredOfficialTime = (stored) => {
  if (!stored) return null;
  let raw = stored;
  if (typeof stored === "string") {
    try {
      raw = JSON.parse(stored);
    } catch {
      return null;
    }
  }
  const { value } = validateOfficialTime(raw);
  return value || null;
};

const dayOfDate = (date) => {
  if (date instanceof Date) return date.getUTCDay();
  const text = String(date || "").slice(0, 10);
  const parsed = new Date(`${text}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.getUTCDay();
};

/** Whether a date ("YYYY-MM-DD" or a UTC Date) is a scheduled workday. */
export const isWorkDay = (schedule, date) => {
  const day = dayOfDate(date);
  return day !== null && (schedule?.workDays || DEFAULT_OFFICIAL_TIME.workDays).includes(day);
};

/**
 * The schedule of one date: with `days`, timeIn/timeOut/break and the
 * required minutes come from that day's own periods. Without `days` it is
 * the schedule itself.
 */
export const scheduleOnDate = (schedule, date) => {
  if (!Array.isArray(schedule?.days)) return schedule;
  const day = dayOfDate(date);
  if (day === null) return schedule;
  const sessions = sessionsOfEntry(schedule.days[day]);
  if (!sessions.length) return schedule;
  const { days: _days, ...rest } = schedule;
  return {
    ...rest,
    timeIn: toClock(sessions[0].start),
    timeOut: toClock(sessions[sessions.length - 1].end),
    breakStart: sessions.length > 1 ? toClock(sessions[0].end) : null,
    breakEnd: sessions.length > 1 ? toClock(sessions[1].start) : null,
    daySessions: sessions
  };
};

/** Minutes of work required on a date (0 on rest days). */
export const requiredMinutesOn = (schedule, date) => (isWorkDay(schedule, date) ? requiredMinutesPerDay(scheduleOnDate(schedule, date)) : 0);

/** Number of scheduled workdays between two "YYYY-MM-DD" dates, inclusive. */
export const countWorkDays = (schedule, startDate, endDate) => {
  const start = new Date(`${String(startDate).slice(0, 10)}T00:00:00.000Z`);
  const end = new Date(`${String(endDate).slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;
  let count = 0;
  for (const cursor = new Date(start); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    if (isWorkDay(schedule, cursor)) count += 1;
  }
  return count;
};

/** Latest on-time arrival in minutes (latest flexi arrival or time in, plus grace). */
export const lateCutoffMinutes = (schedule, date) => {
  if (date) schedule = scheduleOnDate(schedule, date);
  const base = parseClock(schedule?.flexibleUntil) ?? parseClock(schedule?.timeIn);
  return base === null ? null : base + Number(schedule?.graceMinutes || 0);
};

export const isLateArrival = (schedule, arrival, date) => {
  const minutes = typeof arrival === "number" ? arrival : parseClock(arrival);
  const cutoff = lateCutoffMinutes(schedule, date);
  return minutes !== null && cutoff !== null && minutes > cutoff;
};

/**
 * Tardiness and undertime for one day, from the first arrival and the last
 * departure. Fixed schedules expect the official time out; flexitime expects
 * (actual start + required hours + break), where the start is clamped to the
 * flexible window. Pass `date` when the hours differ by day.
 */
export const evaluateWorkDay = (schedule, { arrival, departure, date } = {}) => {
  if (date) schedule = scheduleOnDate(schedule, date);
  const arrivalMinutes = typeof arrival === "number" ? arrival : parseClock(arrival);
  const departureMinutes = typeof departure === "number" ? departure : parseClock(departure);
  const timeIn = parseClock(schedule?.timeIn);
  const timeOut = parseClock(schedule?.timeOut);
  if (arrivalMinutes === null || departureMinutes === null || timeIn === null || timeOut === null || departureMinutes <= arrivalMinutes) {
    return null;
  }

  const flexibleUntil = parseClock(schedule.flexibleUntil);
  const latestStart = flexibleUntil ?? timeIn;
  const grace = Number(schedule.graceMinutes || 0);
  const lateMinutes = arrivalMinutes > latestStart + grace ? arrivalMinutes - latestStart : 0;

  const expectedDeparture = flexibleUntil !== null
    ? Math.min(Math.max(arrivalMinutes, timeIn), flexibleUntil) + requiredMinutesPerDay(schedule) + breakMinutesOf(schedule)
    : timeOut;
  const earlyOutMinutes = Math.max(0, expectedDeparture - departureMinutes);

  return {
    lateMinutes,
    earlyOutMinutes,
    undertimeMinutes: lateMinutes + earlyOutMinutes,
    expectedDeparture: toClock(expectedDeparture)
  };
};

const formatDays = (workDays = []) => {
  const days = [...workDays].sort((a, b) => a - b);
  const contiguous = days.length > 2 && days.every((day, index) => index === 0 || day === days[index - 1] + 1);
  return contiguous ? `${DAY_LABELS[days[0]]}–${DAY_LABELS[days[days.length - 1]]}` : days.map((day) => DAY_LABELS[day]).join(", ");
};

/** Human summary, e.g. "Mon–Thu, 7:00 AM – 6:00 PM (10 hrs/day)". */
export const describeOfficialTime = (schedule) => {
  if (!schedule) return "";
  if (Array.isArray(schedule.days)) {
    const weekly = weeklyHours(schedule);
    return `${formatDays(schedule.workDays)}, hours vary by day (${Number.isInteger(weekly) ? weekly : weekly.toFixed(1)} hrs/week)`;
  }
  const hours = requiredMinutesPerDay(schedule) / 60;
  const hoursText = `${Number.isInteger(hours) ? hours : hours.toFixed(1)} hrs/day`;
  const times = schedule.flexibleUntil
    ? `arrive ${formatClock12(schedule.timeIn)}–${formatClock12(schedule.flexibleUntil)}`
    : `${formatClock12(schedule.timeIn)} – ${formatClock12(schedule.timeOut)}`;
  return `${formatDays(schedule.workDays)}, ${times} (${hoursText})`;
};

export const weeklyHours = (schedule) => {
  if (Array.isArray(schedule?.days)) {
    return (schedule.workDays || []).reduce((sum, day) => sum + minutesOfSessions(sessionsOfEntry(schedule.days[day])), 0) / 60;
  }
  return (requiredMinutesPerDay(schedule) * (schedule?.workDays?.length || 0)) / 60;
};

/**
 * Effective schedule for an employee: personal override → office schedule →
 * system default.
 */
export const resolveOfficialTime = ({ employeeOverride, officeSchedule, systemDefault } = {}) => {
  const personal = parseStoredOfficialTime(employeeOverride);
  if (personal) return { schedule: personal, source: "employee" };
  const office = parseStoredOfficialTime(officeSchedule);
  if (office) return { schedule: office, source: "office" };
  return { schedule: parseStoredOfficialTime(systemDefault) || { ...DEFAULT_OFFICIAL_TIME }, source: "default" };
};

/** Compact API payload describing an effective schedule. */
export const officialTimePayload = (resolved) => ({
  ...resolved.schedule,
  source: resolved.source,
  label: describeOfficialTime(resolved.schedule),
  hoursPerDay: requiredMinutesPerDay(resolved.schedule) / 60,
  hoursPerWeek: weeklyHours(resolved.schedule)
});

/** First arrival and last departure punches of an attendance record. */
export const punchesOf = (record) => ({
  arrival: record?.amTimeIn || record?.timeIn || record?.noonTimeIn || record?.pmTimeIn || null,
  departure: record?.eveningTimeOut || record?.pmTimeOut || record?.timeOut || record?.noonTimeOut || record?.amTimeOut || null
});

/** Minutes actually worked from the AM/PM pairs (or the single in/out pair). */
export const workedMinutesOf = (record) => {
  const span = (start, end) => {
    const a = parseClock(start);
    const b = parseClock(end);
    return a !== null && b !== null && b > a ? b - a : 0;
  };
  const am = span(record?.amTimeIn, record?.amTimeOut || record?.noonTimeOut);
  const pm = span(record?.pmTimeIn || record?.noonTimeIn, record?.pmTimeOut);
  // Evening (PM) session, when the day has one.
  const evening = span(record?.eveningTimeIn, record?.eveningTimeOut);
  if (am || pm || evening) return am + pm + evening;
  const { arrival, departure } = punchesOf(record);
  return span(arrival, departure);
};

/**
 * Evaluates an attendance record against the schedule:
 * { workDay, late, lateMinutes, earlyOutMinutes, undertimeMinutes, workedMinutes, status }
 */
export const evaluateAttendanceRecord = (scheduleOfWeek, record) => {
  const date = String(record?.attendanceDate || "").slice(0, 10);
  const workDay = isWorkDay(scheduleOfWeek, date);
  // That day's own hours when they differ by day.
  const schedule = scheduleOnDate(scheduleOfWeek, date);
  const { arrival, departure } = punchesOf(record);
  const late = workDay && isLateArrival(schedule, arrival);
  const day = workDay ? evaluateWorkDay(schedule, { arrival, departure }) : null;
  const workedMinutes = workedMinutesOf(record);
  const lateMinutes = day?.lateMinutes ?? (late ? Math.max(0, parseClock(arrival) - (parseClock(schedule.flexibleUntil) ?? parseClock(schedule.timeIn))) : 0);
  const earlyOutMinutes = day?.earlyOutMinutes ?? 0;
  const undertimeMinutes = lateMinutes + earlyOutMinutes;

  let status = "Present";
  if (!workDay) status = "Rest day work";
  else if (!departure || !arrival) status = "Incomplete";
  else if (undertimeMinutes > 0) status = lateMinutes > 0 && earlyOutMinutes === 0 ? "Late" : "Undertime";

  return { workDay, late, lateMinutes, earlyOutMinutes, undertimeMinutes, workedMinutes, status };
};
