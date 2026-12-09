import { getAuthToken } from "./authSession";

/**
 * Client-side mirror of backend/utils/officialTime.js: presets, labels and the
 * per-day evaluation used to show attendance status against official time.
 */

export const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const ARRANGEMENT_LABELS = {
  standard: "Regular",
  compressed: "Compressed work week",
  flexitime: "Flexitime",
  custom: "Custom"
};

export const ARRANGEMENT_HINTS = {
  standard: "Fixed 8-hour days, Monday to Friday.",
  compressed: "40 hours in fewer, longer days (e.g. 4 × 10 hours). Rest days are not absences.",
  flexitime: "Arrive anytime within a window and render the required hours from arrival.",
  custom: "Any days and hours set by HR."
};

export const FALLBACK_PRESETS = {
  standard: { arrangement: "standard", workDays: [1, 2, 3, 4, 5], timeIn: "08:00", timeOut: "17:00", breakStart: "12:00", breakEnd: "13:00", flexibleUntil: null, graceMinutes: 0 },
  compressed: { arrangement: "compressed", workDays: [1, 2, 3, 4], timeIn: "07:00", timeOut: "18:00", breakStart: "12:00", breakEnd: "13:00", flexibleUntil: null, graceMinutes: 0 },
  flexitime: { arrangement: "flexitime", workDays: [1, 2, 3, 4, 5], timeIn: "07:00", timeOut: "16:00", breakStart: "12:00", breakEnd: "13:00", flexibleUntil: "09:00", graceMinutes: 0 }
};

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

export const formatClock12 = (value) => {
  const minutes = typeof value === "number" ? value : parseClock(value);
  if (!Number.isFinite(minutes)) return "";
  const hours24 = Math.floor(minutes / 60) % 24;
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(minutes % 60).padStart(2, "0")} ${hours24 >= 12 ? "PM" : "AM"}`;
};

const breakMinutesOf = (schedule) => {
  const start = parseClock(schedule?.breakStart);
  const end = parseClock(schedule?.breakEnd);
  return start !== null && end !== null && end > start ? end - start : 0;
};

/* ---- Hours by day: morning, afternoon and evening of each day ---- */

export const PERIODS = ["morning", "afternoon", "evening"];
export const PERIOD_LABELS = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** Monday first, as on the weekly table. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

const emptyDay = () => ({ morning: null, afternoon: null, evening: null });

/** Complete periods of one day, as [{ start, end }] in minutes. */
export const sessionsOfDay = (entry) => PERIODS
  .map((period) => entry?.[period])
  .filter((session) => session && parseClock(session.in) !== null && parseClock(session.out) !== null)
  .map((session) => ({ start: parseClock(session.in), end: parseClock(session.out) }));

/** Minutes of work in one day of the weekly table. */
export const minutesOfDay = (entry) => sessionsOfDay(entry).reduce((total, session) => total + Math.max(0, session.end - session.start), 0);

const toClock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/**
 * The weekly table that same-every-day hours describe: with a break,
 * morning = time in → break and afternoon = break → time out; without one,
 * a single period named by the time of day it starts. (Same as the API.)
 */
export const uniformDays = (schedule) => Array.from({ length: 7 }, (_, day) => {
  const entry = emptyDay();
  if (!(schedule?.workDays || []).includes(day) || !schedule.timeIn || !schedule.timeOut) return entry;
  if (schedule.breakStart && schedule.breakEnd) {
    entry.morning = { in: schedule.timeIn, out: schedule.breakStart };
    entry.afternoon = { in: schedule.breakEnd, out: schedule.timeOut };
    return entry;
  }
  const start = parseClock(schedule.timeIn) ?? 0;
  entry[start < 12 * 60 ? "morning" : start < 18 * 60 ? "afternoon" : "evening"] = { in: schedule.timeIn, out: schedule.timeOut };
  return entry;
});

/** Morning/afternoon/evening hours of each day (index 0 = Sunday). */
export const weeklyTimetable = (schedule) => (Array.isArray(schedule?.days) ? schedule.days : uniformDays(schedule));

/** One date's own hours when they differ by day (timeIn/timeOut/break of that day). */
export const scheduleOnDate = (schedule, dateKey) => {
  if (!Array.isArray(schedule?.days)) return schedule;
  const day = new Date(`${String(dateKey).slice(0, 10)}T00:00:00Z`).getUTCDay();
  const sessions = sessionsOfDay(schedule.days[day]);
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

/** Minutes of work in a whole week. */
export const weeklyMinutes = (schedule) => (Array.isArray(schedule?.days)
  ? (schedule.workDays || []).reduce((sum, day) => sum + minutesOfDay(schedule.days[day]), 0)
  : requiredMinutesPerDay(schedule) * (schedule?.workDays?.length || 0));

export const requiredMinutesPerDay = (schedule) => {
  if (Array.isArray(schedule?.daySessions)) {
    return schedule.daySessions.reduce((total, session) => total + Math.max(0, session.end - session.start), 0);
  }
  // Hours that differ by day: the average workday (as the API computes it).
  if (Array.isArray(schedule?.days)) {
    const workDays = schedule.workDays || [];
    return workDays.length ? Math.round(workDays.reduce((sum, day) => sum + minutesOfDay(schedule.days[day]), 0) / workDays.length) : 0;
  }
  const timeIn = parseClock(schedule?.timeIn);
  const timeOut = parseClock(schedule?.timeOut);
  if (timeIn === null || timeOut === null) return 0;
  return Math.max(0, timeOut - timeIn - breakMinutesOf(schedule));
};

export const formatHours = (minutes) => {
  const hours = minutes / 60;
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
};

export const formatDays = (workDays = []) => {
  const days = [...workDays].sort((a, b) => a - b);
  if (days.length === 0) return "No workdays";
  const contiguous = days.length > 2 && days.every((day, index) => index === 0 || day === days[index - 1] + 1);
  return contiguous ? `${DAY_LABELS[days[0]]}–${DAY_LABELS[days[days.length - 1]]}` : days.map((day) => DAY_LABELS[day]).join(", ");
};

export const describeTimes = (schedule) =>
  Array.isArray(schedule?.days)
    ? "Hours vary by day"
    : schedule?.flexibleUntil
    ? `Arrive ${formatClock12(schedule.timeIn)}–${formatClock12(schedule.flexibleUntil)}`
    : `${formatClock12(schedule?.timeIn)} – ${formatClock12(schedule?.timeOut)}`;

export const describeOfficialTime = (schedule) =>
  Array.isArray(schedule?.days)
    ? `${formatDays(schedule.workDays)}, hours vary by day (${formatHours(weeklyMinutes(schedule))} hrs/week)`
    : schedule ? `${formatDays(schedule.workDays)}, ${describeTimes(schedule)} (${formatHours(requiredMinutesPerDay(schedule))} hrs/day)` : "";

/** Same checks as the API so problems show before saving. */
/**
 * Checks the weekly table: each period needs both times, must end after it
 * starts, and must start after the earlier period of the day ends.
 */
export const validateDays = (days) => {
  let workDays = 0;
  for (const day of WEEK_ORDER) {
    let previousEnd = null;
    let total = 0;
    for (const period of PERIODS) {
      const session = days?.[day]?.[period];
      const inText = session?.in || "";
      const outText = session?.out || "";
      if (!inText && !outText) continue;
      const start = parseClock(inText);
      const end = parseClock(outText);
      const label = `${DAY_NAMES[day]} ${PERIOD_LABELS[period].toLowerCase()}`;
      if (start === null || end === null) return `${label}: enter both a time in and a time out.`;
      if (end <= start) return `${label}: time out must be later than time in.`;
      if (previousEnd !== null && start < previousEnd) return `${DAY_NAMES[day]}: the ${period} must start after the earlier period ends.`;
      previousEnd = end;
      total += end - start;
    }
    if (total > 16 * 60) return `${DAY_NAMES[day]}: a workday cannot exceed 16 hours.`;
    if (total > 0) workDays += 1;
  }
  return workDays ? "" : "Set the hours of at least one day.";
};

export const validateSchedule = (schedule) => {
  // Hours edited day by day in the weekly table.
  if (schedule?.customDays && schedule.arrangement !== "flexitime") {
    const problem = validateDays(schedule.days);
    if (problem) return problem;
    const grace = Number(schedule.graceMinutes ?? 0);
    if (!Number.isFinite(grace) || grace < 0 || grace > 60) return "Grace period must be between 0 and 60 minutes.";
    return "";
  }
  if (!schedule?.workDays?.length) return "Choose at least one workday.";
  const timeIn = parseClock(schedule.timeIn);
  const timeOut = parseClock(schedule.timeOut);
  if (timeIn === null || timeOut === null) return "Time in and time out must be valid times.";
  if (timeOut <= timeIn) return "Time out must be later than time in.";
  const hasBreak = schedule.breakStart && schedule.breakEnd;
  if (hasBreak) {
    const start = parseClock(schedule.breakStart);
    const end = parseClock(schedule.breakEnd);
    if (start === null || end === null || end <= start) return "Break end must be later than break start.";
    if (start < timeIn || end > timeOut) return "The break must fall between time in and time out.";
  }
  if (schedule.arrangement === "flexitime" || schedule.flexibleUntil) {
    const until = parseClock(schedule.flexibleUntil);
    if (until === null || until < timeIn) return "Latest arrival must be on or after the earliest time in.";
    if (hasBreak && until >= parseClock(schedule.breakStart)) return "Latest arrival must be before the break.";
  }
  const grace = Number(schedule.graceMinutes ?? 0);
  if (!Number.isFinite(grace) || grace < 0 || grace > 60) return "Grace period must be between 0 and 60 minutes.";
  const required = requiredMinutesPerDay(schedule);
  if (required <= 0) return "The schedule must include working hours.";
  if (required > 16 * 60) return "A workday cannot exceed 16 hours.";
  return "";
};

/** Strips API-only fields so a payload can be edited and sent back. */
export const toEditableSchedule = (schedule) => ({
  arrangement: schedule?.arrangement || "custom",
  workDays: [...(schedule?.workDays || [1, 2, 3, 4, 5])],
  timeIn: schedule?.timeIn || "08:00",
  timeOut: schedule?.timeOut || "17:00",
  breakStart: schedule?.breakStart || "",
  breakEnd: schedule?.breakEnd || "",
  flexibleUntil: schedule?.flexibleUntil || "",
  graceMinutes: Number(schedule?.graceMinutes || 0),
  // The weekly table, with "" for empty times so inputs stay controlled.
  days: editableDays(weeklyTimetable(schedule || { workDays: [1, 2, 3, 4, 5], timeIn: "08:00", timeOut: "17:00" })),
  // True when the hours differ by day (the table is the source of truth).
  customDays: Array.isArray(schedule?.days)
});

/** Weekly table with every period present ({ in: "", out: "" } when empty). */
export const editableDays = (days) => Array.from({ length: 7 }, (_, day) => Object.fromEntries(
  PERIODS.map((period) => [period, { in: days?.[day]?.[period]?.in || "", out: days?.[day]?.[period]?.out || "" }])
));

/** Days of an editable weekly table that have any hours. */
export const workDaysOfTable = (days) => [0, 1, 2, 3, 4, 5, 6].filter((day) => PERIODS.some((period) => days?.[day]?.[period]?.in || days?.[day]?.[period]?.out));

const payloadDays = (days) => Array.from({ length: 7 }, (_, day) => Object.fromEntries(
  PERIODS.map((period) => {
    const session = days?.[day]?.[period];
    return [period, session?.in && session?.out ? { in: session.in, out: session.out } : null];
  })
));

export const toSchedulePayload = (draft) => (draft.customDays && draft.arrangement !== "flexitime"
  ? {
    arrangement: draft.arrangement,
    days: payloadDays(draft.days),
    graceMinutes: Number(draft.graceMinutes || 0)
  }
  : {
  arrangement: draft.arrangement,
  workDays: draft.workDays,
  timeIn: draft.timeIn,
  timeOut: draft.timeOut,
  breakStart: draft.breakStart || null,
  breakEnd: draft.breakEnd || null,
  flexibleUntil: draft.arrangement === "flexitime" ? draft.flexibleUntil || null : null,
  graceMinutes: Number(draft.graceMinutes || 0)
});

export const isWorkDay = (schedule, dateKey) => {
  const day = new Date(`${String(dateKey).slice(0, 10)}T00:00:00Z`).getUTCDay();
  return (schedule?.workDays || [1, 2, 3, 4, 5]).includes(day);
};

/** Tardiness/undertime for one day; null when punches are incomplete. */
export const evaluateWorkDay = (scheduleOfWeek, arrival, departure, dateKey) => {
  // That day's own hours when they differ by day.
  const schedule = dateKey ? scheduleOnDate(scheduleOfWeek, dateKey) : scheduleOfWeek;
  const a = typeof arrival === "number" ? arrival : parseClock(arrival);
  const d = typeof departure === "number" ? departure : parseClock(departure);
  const timeIn = parseClock(schedule?.timeIn);
  const timeOut = parseClock(schedule?.timeOut);
  if (a === null || d === null || timeIn === null || timeOut === null || d <= a) return null;
  const flexibleUntil = parseClock(schedule.flexibleUntil);
  const latestStart = flexibleUntil ?? timeIn;
  const lateMinutes = a > latestStart + Number(schedule.graceMinutes || 0) ? a - latestStart : 0;
  const expectedDeparture = flexibleUntil !== null
    ? Math.min(Math.max(a, timeIn), flexibleUntil) + requiredMinutesPerDay(schedule) + breakMinutesOf(schedule)
    : timeOut;
  const earlyOutMinutes = Math.max(0, expectedDeparture - d);
  return { lateMinutes, earlyOutMinutes, undertimeMinutes: lateMinutes + earlyOutMinutes, expectedDeparture };
};

export const formatDuration = (minutes) => {
  const value = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(value / 60);
  const rest = value % 60;
  if (!hours) return `${rest}m`;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
};

export const SOURCE_LABELS = {
  employee: "Personal",
  office: "Department",
  default: "Default"
};

const request = async (API, path, { method = "GET", body } = {}) => {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${getAuthToken()}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || "Request failed.");
  return data;
};

export const fetchOfficialTimeSettings = (API) => request(API, "/api/official-time");

export const saveDefaultOfficialTime = (API, schedule) =>
  request(API, "/api/official-time/default", { method: "PUT", body: schedule });

export const saveOfficeOfficialTime = (API, office, schedule) =>
  request(API, `/api/official-time/offices/${encodeURIComponent(office)}`, { method: "PUT", body: schedule || { reset: true } });

export const saveEmployeeOfficialTime = (API, userId, schedule) =>
  request(API, `/api/admin/users/${userId}/official-time`, { method: "PUT", body: { officialTime: schedule } });
