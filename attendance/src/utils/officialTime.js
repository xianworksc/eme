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

export const requiredMinutesPerDay = (schedule) => {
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
  schedule?.flexibleUntil
    ? `Arrive ${formatClock12(schedule.timeIn)}–${formatClock12(schedule.flexibleUntil)}`
    : `${formatClock12(schedule?.timeIn)} – ${formatClock12(schedule?.timeOut)}`;

export const describeOfficialTime = (schedule) =>
  schedule ? `${formatDays(schedule.workDays)}, ${describeTimes(schedule)} (${formatHours(requiredMinutesPerDay(schedule))} hrs/day)` : "";

/** Same checks as the API so problems show before saving. */
export const validateSchedule = (schedule) => {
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
  graceMinutes: Number(schedule?.graceMinutes || 0)
});

export const toSchedulePayload = (draft) => ({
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
export const evaluateWorkDay = (schedule, arrival, departure) => {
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
