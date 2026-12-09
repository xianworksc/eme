import fs from "fs";
import PDFDocument from "pdfkit";
import { Op, fn, col } from "sequelize";
import AttendanceRecord from "../models/AttendanceRecord.js";
import StaffNotification from "../models/StaffNotification.js";
import User from "../models/User.js";
import { buildAttendanceSummary } from "../utils/attendanceSummary.js";
import { resolveEmployeeMatch } from "../utils/employeeIdentity.js";
import { detectAttendanceAnomaly } from "../utils/anomalyDetection.js";
import { buildAbsenceAlertMessage, hasExceededAbsenceLimit } from "../utils/absenceAlert.js";
import { detectSuspiciousTimeIn } from "../utils/suspiciousTimeIn.js";
import { buildCscForm48Groups, normalizeBiometricKey } from "../utils/cscForm48Groups.js";
import { detectRepeatedLatePattern } from "../utils/repeatedLatePattern.js";
import { detectSharedPunchPatterns } from "../utils/fakeAttendanceReview.js";
import { detectSuddenScheduleInconsistencies } from "../utils/scheduleInconsistency.js";
import { buildPossibleTimeTheftReview } from "../utils/possibleTimeTheftReview.js";
import {
  DAY_PERIODS,
  countWorkDays,
  describeOfficialTime,
  evaluateAttendanceRecord,
  evaluateWorkDay,
  formatClock12,
  isWorkDay,
  officialTimePayload,
  scheduleOnDate,
  weeklyTimetable
} from "../utils/officialTime.js";
import { getOfficialTimeConfig, resolveUserOfficialTime } from "../utils/officialTimeService.js";

const REQUIRED_HEADERS = {
  employeeBiometricId: ["employee_id", "employeeid", "biometric_id", "biometricid", "id", "enroll_id", "enrollid"],
  employeeName: ["employee", "employee_name", "name", "complete_name", "completename"],
  attendanceDate: ["date", "attendance_date", "day"],
  timeIn: ["timein", "time_in", "in", "arrival"],
  timeOut: ["timeout", "time_out", "out", "departure"],
  remarks: ["remarks", "remark", "note", "notes"]
};

const normalizeHeader = (header) => String(header || "").trim().toLowerCase().replace(/\s+/g, "_");

const parseCsvLine = (line) => {
  const cells = [];
  let current = "";
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    const nextCharacter = line[index + 1];

    if (character === '"') {
      if (inQuotes && nextCharacter === '"') {
        current += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (character === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
      continue;
    }

    current += character;
  }

  cells.push(current.trim());
  return cells;
};

const detectDelimiter = (line) => {
  const candidates = [",", "\t", ";", "|"];
  const scored = candidates.map((candidate) => ({
    delimiter: candidate,
    count: line.split(candidate).length - 1
  }));

  scored.sort((left, right) => right.count - left.count);

  if (scored[0]?.count > 0) {
    return scored[0].delimiter;
  }

  return ",";
};

const parseDelimitedLine = (line, delimiter) => {
  if (delimiter === ",") {
    return parseCsvLine(line);
  }

  return String(line || "")
    .split(delimiter)
    .map((cell) => String(cell || "").trim());
};

const resolveHeaderIndexes = (headerCells) => {
  const normalizedHeaders = headerCells.map(normalizeHeader);
  const resolved = {};

  Object.entries(REQUIRED_HEADERS).forEach(([field, aliases]) => {
    const matchIndex = normalizedHeaders.findIndex((header) => aliases.includes(header));
    resolved[field] = matchIndex;
  });

  return resolved;
};

const hasHeaderRow = (headerCells) => {
  const normalizedHeaders = headerCells.map(normalizeHeader);

  return normalizedHeaders.some((header) =>
    Object.values(REQUIRED_HEADERS).some((aliases) => aliases.includes(header))
  );
};

const looksLikeDateTime = (value) => {
  const text = String(value || "").trim();

  if (!text) {
    return false;
  }

  const explicitDateTimePattern = /\d{4}[-/]\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(?::\d{2})?/;

  if (explicitDateTimePattern.test(text)) {
    return true;
  }

  const parsedDate = new Date(text);

  if (Number.isNaN(parsedDate.getTime())) {
    return false;
  }

  return text.includes(":") || text.toLowerCase().includes("am") || text.toLowerCase().includes("pm");
};

const resolveDateTimeColumnIndex = (cells) => {
  const matchedIndex = (cells || []).findIndex((cell) => looksLikeDateTime(cell));
  return matchedIndex >= 0 ? matchedIndex : 1;
};

const toDateOnly = (value) => {
  const parsedDate = new Date(String(value || "").trim());

  if (Number.isNaN(parsedDate.getTime())) {
    return null;
  }

  return parsedDate.toISOString().slice(0, 10);
};

const toTimeMinutes = (value) => {
  const textValue = String(value || "").trim();

  if (!textValue) {
    return null;
  }

  const parsedDate = new Date(textValue);

  if (!Number.isNaN(parsedDate.getTime())) {
    return parsedDate.getHours() * 60 + parsedDate.getMinutes();
  }

  const match = textValue.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);

  if (!match) {
    return null;
  }

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = String(match[3] || "").toUpperCase();

  if (!Number.isFinite(hour) || !Number.isFinite(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }

  if (meridiem === "AM") {
    if (hour === 12) {
      hour = 0;
    }
  } else if (meridiem === "PM") {
    if (hour < 12) {
      hour += 12;
    }
  }

  return hour * 60 + minute;
};

const toTimeSeconds = (value) => {
  const textValue = String(value || "").trim();

  if (!textValue) {
    return null;
  }

  const parsedDate = new Date(textValue);

  if (!Number.isNaN(parsedDate.getTime())) {
    return parsedDate.getHours() * 3600 + parsedDate.getMinutes() * 60 + parsedDate.getSeconds();
  }

  const match = textValue.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);

  if (!match) {
    return null;
  }

  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = Number(match[3] || 0);
  const meridiem = String(match[4] || "").toUpperCase();

  if (
    !Number.isFinite(hour) ||
    !Number.isFinite(minute) ||
    !Number.isFinite(second) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }

  if (meridiem === "AM") {
    if (hour === 12) {
      hour = 0;
    }
  } else if (meridiem === "PM") {
    if (hour < 12) {
      hour += 12;
    }
  }

  return hour * 3600 + minute * 60 + second;
};

const formatSecondsTo24Hour = (seconds) => {
  if (!Number.isFinite(seconds)) {
    return null;
  }

  const safeSeconds = Math.max(0, Math.min(24 * 3600 - 1, Number(seconds)));
  const hour = Math.floor(safeSeconds / 3600);
  const minute = Math.floor((safeSeconds % 3600) / 60);
  const second = safeSeconds % 60;

  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`;
};

const extractDateAndTimeFromDateTime = (value) => {
  const textValue = String(value || "").trim();

  if (!textValue) {
    return { dateOnly: null, timeOnly: null, seconds: null };
  }

  const explicitMatch = textValue.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/);

  if (explicitMatch) {
    const dateOnly = explicitMatch[1];
    const seconds = toTimeSeconds(explicitMatch[2]);

    return {
      dateOnly,
      timeOnly: formatSecondsTo24Hour(seconds),
      seconds
    };
  }

  const parsedDate = new Date(textValue);

  if (!Number.isNaN(parsedDate.getTime())) {
    const dateOnly = parsedDate.toISOString().slice(0, 10);
    const hasTimeComponent = textValue.includes(":");
    if (!hasTimeComponent) {
      return { dateOnly, timeOnly: null, seconds: null };
    }
    const seconds = parsedDate.getHours() * 3600 + parsedDate.getMinutes() * 60 + parsedDate.getSeconds();

    return {
      dateOnly,
      timeOnly: formatSecondsTo24Hour(seconds),
      seconds
    };
  }

  const seconds = toTimeSeconds(textValue);

  return {
    dateOnly: null,
    timeOnly: formatSecondsTo24Hour(seconds),
    seconds
  };
};

const formatMinutesTo12Hour = (minutes) => {
  if (!Number.isFinite(minutes)) {
    return null;
  }

  const normalizedMinutes = Math.max(0, Math.min(23 * 60 + 59, Number(minutes)));
  const hour24 = Math.floor(normalizedMinutes / 60);
  const minute = normalizedMinutes % 60;
  const meridiem = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;

  return `${String(hour12).padStart(2, "0")}:${String(minute).padStart(2, "0")} ${meridiem}`;
};

const extractDateTimeParts = (value) => {
  const textValue = String(value || "").trim();

  if (!textValue) {
    return { dateOnly: null, timeText: null, minutes: null };
  }

  const parsedDate = new Date(textValue);

  if (!Number.isNaN(parsedDate.getTime())) {
    const dateOnly = parsedDate.toISOString().slice(0, 10);
    const hasTimeComponent = textValue.includes(":");
    if (!hasTimeComponent) {
      return { dateOnly, timeText: null, minutes: null };
    }
    const minutes = parsedDate.getHours() * 60 + parsedDate.getMinutes();

    return {
      dateOnly,
      timeText: formatMinutesTo12Hour(minutes),
      minutes
    };
  }

  const minutes = toTimeMinutes(textValue);

  return {
    dateOnly: null,
    timeText: Number.isFinite(minutes) ? formatMinutesTo12Hour(minutes) : null,
    minutes: Number.isFinite(minutes) ? minutes : null
  };
};

export const assignDailyTimeSlots = (rawTimeValues) => {
  // Convert all punches to comparable seconds, de-duplicate, and sort chronologically.
  const uniqueSortedSeconds = Array.from(
    new Set((rawTimeValues || []).map(toTimeSeconds).filter((seconds) => Number.isFinite(seconds)))
  ).sort((left, right) => left - right);

  if (uniqueSortedSeconds.length === 0) {
    return {
      amTimeIn: null,
      amTimeOut: null,
      noonTimeOut: null,
      pmTimeIn: null,
      noonTimeIn: null,
      pmTimeOut: null,
      eveningTimeIn: null,
      eveningTimeOut: null,
      timeIn: null,
      timeOut: null
    };
  }

  const ELEVEN_AM = 11 * 3600;
  const ONE_PM = 13 * 3600;

  let amTimeIn = null;
  let amTimeOut = null;
  let noonTimeOut = null;
  let pmTimeIn = null;
  let noonTimeIn = null;
  let pmTimeOut = null;
  // Evening (PM) session: the 5th and 6th punches of a day, e.g. an employee
  // with morning, afternoon and evening hours. Days with up to 4 punches are
  // read exactly as before.
  const eveningTimeIn = uniqueSortedSeconds.length >= 5 ? formatSecondsTo24Hour(uniqueSortedSeconds[4]) : null;
  const eveningTimeOut = uniqueSortedSeconds.length >= 6 ? formatSecondsTo24Hour(uniqueSortedSeconds[5]) : null;

  if (uniqueSortedSeconds.length >= 4) {
    const first = uniqueSortedSeconds[0];
    const second = uniqueSortedSeconds[1];
    const third = uniqueSortedSeconds[2];
    const fourth = uniqueSortedSeconds[3];

    amTimeIn = formatSecondsTo24Hour(first);
    amTimeOut = formatSecondsTo24Hour(second);
    noonTimeOut = amTimeOut;
    pmTimeIn = formatSecondsTo24Hour(third);
    noonTimeIn = pmTimeIn;
    pmTimeOut = formatSecondsTo24Hour(fourth);
  } else if (uniqueSortedSeconds.length === 3) {
    const first = uniqueSortedSeconds[0];
    const second = uniqueSortedSeconds[1];
    const third = uniqueSortedSeconds[2];

    if (first < ELEVEN_AM) {
      amTimeIn = formatSecondsTo24Hour(first);

      if (second > ELEVEN_AM && second <= ONE_PM) {
        amTimeOut = formatSecondsTo24Hour(second);
        noonTimeOut = amTimeOut;
        pmTimeIn = formatSecondsTo24Hour(second);
        noonTimeIn = pmTimeIn;
      } else if (second <= ELEVEN_AM) {
        amTimeOut = formatSecondsTo24Hour(second);
        noonTimeOut = amTimeOut;
      } else {
        pmTimeIn = formatSecondsTo24Hour(second);
        noonTimeIn = pmTimeIn;
      }

      pmTimeOut = formatSecondsTo24Hour(third);
    } else if (first > ELEVEN_AM && first <= ONE_PM) {
      amTimeOut = formatSecondsTo24Hour(first);
      noonTimeOut = amTimeOut;
      pmTimeIn = formatSecondsTo24Hour(second);
      noonTimeIn = pmTimeIn;
      pmTimeOut = formatSecondsTo24Hour(third);
    } else {
      pmTimeIn = formatSecondsTo24Hour(second);
      noonTimeIn = pmTimeIn;
      pmTimeOut = formatSecondsTo24Hour(third);
    }
  } else if (uniqueSortedSeconds.length === 2) {
    const first = uniqueSortedSeconds[0];
    const second = uniqueSortedSeconds[1];

    if (first < ELEVEN_AM && second > ELEVEN_AM && second <= ONE_PM) {
      amTimeIn = formatSecondsTo24Hour(first);
      amTimeOut = formatSecondsTo24Hour(second);
      noonTimeOut = amTimeOut;
      pmTimeIn = formatSecondsTo24Hour(second);
      noonTimeIn = pmTimeIn;
    } else if (first < ELEVEN_AM) {
      amTimeIn = formatSecondsTo24Hour(first);
      pmTimeOut = formatSecondsTo24Hour(second);
    } else if (first > ELEVEN_AM && first <= ONE_PM) {
      amTimeOut = formatSecondsTo24Hour(first);
      noonTimeOut = amTimeOut;
      pmTimeIn = formatSecondsTo24Hour(first);
      noonTimeIn = pmTimeIn;
      pmTimeOut = formatSecondsTo24Hour(second);
    } else {
      pmTimeIn = formatSecondsTo24Hour(first);
      noonTimeIn = pmTimeIn;
      pmTimeOut = formatSecondsTo24Hour(second);
    }
  } else {
    const only = uniqueSortedSeconds[0];

    if (only < ELEVEN_AM) {
      amTimeIn = formatSecondsTo24Hour(only);
    } else if (only <= ONE_PM) {
      amTimeOut = formatSecondsTo24Hour(only);
      noonTimeOut = amTimeOut;
      pmTimeIn = formatSecondsTo24Hour(only);
      noonTimeIn = pmTimeIn;
    } else {
      pmTimeOut = formatSecondsTo24Hour(only);
    }
  }

  const timeIn = amTimeIn || pmTimeIn || formatSecondsTo24Hour(uniqueSortedSeconds[0]);
  const timeOut = eveningTimeOut || pmTimeOut || amTimeOut || null;

  return {
    amTimeIn,
    amTimeOut,
    noonTimeOut,
    pmTimeIn,
    noonTimeIn,
    pmTimeOut,
    eveningTimeIn,
    eveningTimeOut,
    timeIn,
    timeOut
  };
};

const MONTH_LABELS = [
  "JANUARY",
  "FEBRUARY",
  "MARCH",
  "APRIL",
  "MAY",
  "JUNE",
  "JULY",
  "AUGUST",
  "SEPTEMBER",
  "OCTOBER",
  "NOVEMBER",
  "DECEMBER"
];

const getMonthLabel = (yearMonth) => {
  const [year, month] = String(yearMonth || "").split("-");
  const monthIndex = Math.max(1, Math.min(12, Number(month || 1))) - 1;
  return `${MONTH_LABELS[monthIndex]} ${year || ""}`.trim();
};

const buildDayRows = (records, yearMonth, officialTime = null) => {
  const [year, month] = String(yearMonth).split("-").map((value) => Number(value));
  const daysInMonth = new Date(year, month, 0).getDate();

  const rows = Array.from({ length: 31 }, (_, index) => {
    const dayNumber = index + 1;

    return {
      day: dayNumber,
      amArrival: "",
      amDeparture: "",
      pmArrival: "",
      pmDeparture: "",
      undertimeHours: "",
      undertimeMinutes: "",
      __mins: {
        amArrival: null,
        amDeparture: null,
        pmArrival: null,
        pmDeparture: null
      }
    };
  });

  const applySlotMin = (row, key, rawValue) => {
    const minutes = toTimeMinutes(rawValue);

    if (!Number.isFinite(minutes)) {
      return;
    }

    const current = row.__mins[key];

    if (!Number.isFinite(current) || minutes < current) {
      row.__mins[key] = minutes;
      row[key] = formatMinutesTo12Hour(minutes);
    }
  };

  const applySlotMax = (row, key, rawValue) => {
    const minutes = toTimeMinutes(rawValue);

    if (!Number.isFinite(minutes)) {
      return;
    }

    const current = row.__mins[key];

    if (!Number.isFinite(current) || minutes > current) {
      row.__mins[key] = minutes;
      row[key] = formatMinutesTo12Hour(minutes);
    }
  };

  records.forEach((record) => {
    const dayNumber = Number(String(record.attendanceDate || "").slice(-2));

    if (!Number.isFinite(dayNumber) || dayNumber < 1 || dayNumber > 31) {
      return;
    }

    const row = rows[dayNumber - 1];
    const remarkText = String(record.remarks || "").toUpperCase();

    if (remarkText.includes("HOLI")) {
      row.amArrival = "HOLI";
      row.amDeparture = "DAY";
      row.pmArrival = "";
      row.pmDeparture = "";
      return;
    }

    if (
      record.amTimeIn ||
      record.amTimeOut ||
      record.noonTimeOut ||
      record.pmTimeIn ||
      record.noonTimeIn ||
      record.pmTimeOut ||
      record.eveningTimeOut
    ) {
      const resolvedAmTimeOut = record.noonTimeOut || record.amTimeOut;
      const resolvedPmTimeIn = record.noonTimeIn || record.pmTimeIn;

      applySlotMin(row, "amArrival", record.amTimeIn);
      applySlotMax(row, "amDeparture", resolvedAmTimeOut);
      applySlotMin(row, "pmArrival", resolvedPmTimeIn);
      // Form 48 has AM and PM only: on days with an evening session the last
      // departure of the day is the PM departure.
      applySlotMax(row, "pmDeparture", record.eveningTimeOut || record.pmTimeOut);

      return;
    }

    if (record.timeIn) {
      const timeInText = String(record.timeIn);
      const timeInMinutes = toTimeMinutes(timeInText);

      if (Number.isFinite(timeInMinutes) && timeInMinutes >= 12 * 60) {
        applySlotMin(row, "pmArrival", timeInText);
      } else {
        applySlotMin(row, "amArrival", timeInText);
      }
    }

    if (record.timeOut) {
      const timeOutText = String(record.timeOut);
      const timeOutMinutes = toTimeMinutes(timeOutText);

      if (Number.isFinite(timeOutMinutes) && timeOutMinutes < 13 * 60) {
        applySlotMax(row, "amDeparture", timeOutText);
      } else {
        applySlotMax(row, "pmDeparture", timeOutText);
      }
    }
  });

  // Rest days without punches are labelled across the row (e.g. SATURDAY),
  // as on printed Form 48; rows past the end of the month stay blank.
  const WEEKDAY_LABELS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
  rows.forEach((row) => {
    if (row.day > daysInMonth) {
      row.outOfMonth = true;
      return;
    }
    const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(row.day).padStart(2, "0")}`;
    const hasEntry = row.amArrival || row.amDeparture || row.pmArrival || row.pmDeparture;
    if (!hasEntry && !isWorkDay(officialTime, dateKey)) {
      row.restDayLabel = WEEKDAY_LABELS[new Date(`${dateKey}T00:00:00Z`).getUTCDay()];
    }
  });

  if (officialTime) {
    rows.forEach((row) => {
      if (row.day > daysInMonth) return;
      const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(row.day).padStart(2, "0")}`;
      if (!isWorkDay(officialTime, dateKey)) return;
      const arrival = row.__mins.amArrival ?? row.__mins.pmArrival;
      const departure = row.__mins.pmDeparture ?? row.__mins.amDeparture;
      const evaluation = evaluateWorkDay(officialTime, { arrival, departure, date: dateKey });
      if (!evaluation || evaluation.undertimeMinutes <= 0) return;
      row.undertimeTotal = evaluation.undertimeMinutes;
      row.undertimeHours = String(Math.floor(evaluation.undertimeMinutes / 60));
      row.undertimeMinutes = String(evaluation.undertimeMinutes % 60);
    });
  }

  rows.forEach((row) => {
    delete row.__mins;
  });

  return rows;
};

/** Text for the "Official hours for arrival and departure" lines of Form 48. */
const describeFormOfficialHours = (officialTime) => {
  if (!officialTime) return { regular: "", saturday: "" };
  const { timeIn, flexibleUntil, workDays } = officialTime;
  // Form 48 convention: compact clock times without AM/PM, e.g. 7:00-12:00, 1:00-6:00.
  const compact = (value) => formatClock12(value).replace(/\s?[AP]M$/, "");
  // The morning, afternoon and evening periods of one day of the week.
  const hoursOfDay = (day) => DAY_PERIODS
    .map((period) => weeklyTimetable(officialTime)[day]?.[period])
    .filter(Boolean)
    .map((session) => `${compact(session.in)}-${compact(session.out)}`)
    .join(", ");
  if (flexibleUntil) {
    const hours = `in ${compact(timeIn)}-${compact(flexibleUntil)}`;
    return { regular: `${describeOfficialTime(officialTime).split(",")[0]} ${hours}`, saturday: workDays.includes(6) ? hours : "Rest day" };
  }
  // Regular days: Monday to Friday (the first one worked, when they differ).
  const weekdays = workDays.filter((day) => day >= 1 && day <= 5);
  const regularHours = weekdays.length ? hoursOfDay(weekdays[0]) : "";
  const differs = weekdays.some((day) => hoursOfDay(day) !== regularHours);
  const weekdayLabel = weekdays.length ? describeOfficialTime({ ...officialTime, days: undefined, workDays: weekdays }).split(",")[0] : "";
  return {
    regular: weekdays.length ? `${weekdayLabel} ${regularHours}${differs ? " (varies by day)" : ""}` : "Rest day",
    saturday: workDays.includes(6) ? hoursOfDay(6) : "Rest day"
  };
};

/** Writes one line of text, shrinking the font until it fits `width`. */
const drawFittedText = (doc, text, x, y, width, { maxSize = 6, minSize = 3.5 } = {}) => {
  let size = maxSize;
  doc.font("Helvetica");
  while (size > minSize && doc.fontSize(size).widthOfString(text) > width) size -= 0.25;
  doc.fontSize(size).text(text, x, y + (maxSize - size), { width, align: "center", lineBreak: false, height: maxSize + 1, ellipsis: true });
};

const drawTextInCell = (doc, text, x, y, width, height, options = {}) => {
  const value = String(text == null ? "" : text);
  if (!value) return;
  const { size = 7, bold = false, italic = false, align = "center" } = options;
  doc.font(bold ? "Helvetica-Bold" : italic ? "Helvetica-Oblique" : "Helvetica").fontSize(size);
  // One line only: text never wraps into the next row.
  doc.text(value, x + 1, y + ((height - size) / 2) + 0.5, { width: width - 2, align, lineBreak: false, ellipsis: true });
};

const drawCscForm48 = (doc, {
  x,
  y,
  width,
  employeeName,
  employeeBiometricId,
  monthLabel,
  rows,
  officialHours = { regular: "", saturday: "" }
}) => {
  const name = employeeName || `ID ${employeeBiometricId}`;
  const left = x;
  const right = x + width;

  doc.font("Helvetica-Oblique").fontSize(8);
  doc.text("Civil Service Form No. 48", left + 8, y, { width: width - 16, align: "left" });

  doc.font("Helvetica-Bold").fontSize(12);
  doc.text("DAILY TIME RECORD", left, y + 18, { width, align: "center" });
  doc.font("Helvetica").fontSize(8);
  doc.text("-----o0o-----", left, y + 32, { width, align: "center" });

  const nameTop = y + 50;
  doc.moveTo(left, nameTop + 15).lineTo(right, nameTop + 15).stroke();
  doc.font("Helvetica-Bold").fontSize(9);
  doc.text(name, left, nameTop + 4, { width, align: "center" });
  doc.font("Helvetica").fontSize(7);
  doc.text("(Name)", left, nameTop + 17, { width, align: "center" });

  doc.font("Helvetica-Oblique").fontSize(7);
  doc.text("For the month of", left + 6, nameTop + 34, { width: 72, align: "left" });
  doc.font("Helvetica").fontSize(8);
  doc.text(monthLabel, left + 92, nameTop + 34, { width: width - 100, align: "left" });
  doc.moveTo(left + 88, nameTop + 46).lineTo(right, nameTop + 46).stroke();

  // Official hours: labels in the middle, values on the right with room to read them.
  const hoursLabelX = left + width * 0.42;
  const hoursValueX = left + width * 0.62;
  const hoursValueWidth = right - hoursValueX;
  doc.font("Helvetica-Oblique").fontSize(7);
  doc.text("Official hours for arrival", left + 6, nameTop + 50, { width: hoursLabelX - left - 8, align: "left", lineBreak: false });
  doc.text("and departure", left + 6, nameTop + 58, { width: hoursLabelX - left - 8, align: "left", lineBreak: false });
  doc.text("Regular days", hoursLabelX, nameTop + 50, { width: hoursValueX - hoursLabelX - 2, align: "left", lineBreak: false });
  doc.text("Saturdays", hoursLabelX, nameTop + 58, { width: hoursValueX - hoursLabelX - 2, align: "left", lineBreak: false });
  doc.moveTo(hoursValueX, nameTop + 57).lineTo(right, nameTop + 57).stroke();
  doc.moveTo(hoursValueX, nameTop + 65).lineTo(right, nameTop + 65).stroke();
  if (officialHours.regular) {
    drawFittedText(doc, officialHours.regular, hoursValueX, nameTop + 50, hoursValueWidth, { maxSize: 6.5, minSize: 4 });
    drawFittedText(doc, officialHours.saturday, hoursValueX, nameTop + 58, hoursValueWidth, { maxSize: 6.5, minSize: 4 });
  }

  // Columns fill the whole form width: Day | A.M. arrival/departure |
  // P.M. arrival/departure | Undertime hours/minutes.
  const tableTop = nameTop + 76;
  const dayWidth = 26;
  const timeWidth = (width - dayWidth) * 0.17;
  const undertimeWidth = (width - dayWidth - timeWidth * 4) / 2;
  const colWidths = [dayWidth, timeWidth, timeWidth, timeWidth, timeWidth, undertimeWidth, undertimeWidth];
  const colX = colWidths.reduce((positions, columnWidth) => [...positions, positions[positions.length - 1] + columnWidth], [left]);
  const rowHeight = 12;
  const headerHeight = 12;
  const vLine = (lineX, top, bottom) => doc.moveTo(lineX, top).lineTo(lineX, bottom).stroke();

  // Header (two rows).
  const headerBottom = tableTop + headerHeight * 2;
  doc.rect(left, tableTop, width, headerHeight * 2).stroke();
  [1, 3, 5].forEach((index) => vLine(colX[index], tableTop, headerBottom));
  doc.moveTo(colX[1], tableTop + headerHeight).lineTo(right, tableTop + headerHeight).stroke();
  [2, 4, 6].forEach((index) => vLine(colX[index], tableTop + headerHeight, headerBottom));
  drawTextInCell(doc, "Day", colX[0], tableTop, colWidths[0], headerHeight * 2, { size: 7, bold: true });
  [["A.M.", 1], ["P.M.", 3], ["Undertime", 5]].forEach(([label, index]) => {
    drawTextInCell(doc, label, colX[index], tableTop, colWidths[index] * 2, headerHeight, { size: 7, bold: true });
  });
  ["Arrival", "Departure", "Arrival", "Departure", "Hours", "Minutes"].forEach((label, offset) => {
    drawTextInCell(doc, label, colX[offset + 1], tableTop + headerHeight, colWidths[offset + 1], headerHeight, { size: 6, bold: true });
  });

  // Form 48 times are written without AM/PM (the column says which): 7:57, 12:49.
  const compactTime = (value) => {
    const match = String(value || "").trim().match(/^0?(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?$/i);
    return match ? `${match[1]}:${match[2]}` : String(value || "");
  };

  let rowY = headerBottom;
  rows.forEach((row) => {
    doc.rect(left, rowY, width, rowHeight).stroke();
    drawTextInCell(doc, row.day, colX[0], rowY, colWidths[0], rowHeight, { size: 7, bold: true });
    if (row.restDayLabel) {
      // Rest day: the A.M. and P.M. cells are merged and labelled.
      [1, 5, 6].forEach((index) => vLine(colX[index], rowY, rowY + rowHeight));
      drawTextInCell(doc, row.restDayLabel, colX[1], rowY, colX[5] - colX[1], rowHeight, { size: 6.5, italic: true });
    } else {
      [1, 2, 3, 4, 5, 6].forEach((index) => vLine(colX[index], rowY, rowY + rowHeight));
      [row.amArrival, row.amDeparture, row.pmArrival, row.pmDeparture].forEach((value, offset) => {
        drawTextInCell(doc, compactTime(value), colX[offset + 1], rowY, colWidths[offset + 1], rowHeight, { size: 7.5 });
      });
    }
    // Undertime of minutes only leaves the Hours cell blank instead of "0".
    const undertimeHours = Number(row.undertimeHours) > 0 ? row.undertimeHours : "";
    drawTextInCell(doc, undertimeHours, colX[5], rowY, colWidths[5], rowHeight, { size: 7.5 });
    drawTextInCell(doc, row.undertimeMinutes, colX[6], rowY, colWidths[6], rowHeight, { size: 7.5 });
    rowY += rowHeight;
  });

  // Total row: one label cell, then the undertime totals.
  const totalUndertime = rows.reduce((sum, row) => sum + (row.undertimeTotal || 0), 0);
  doc.rect(left, rowY, width, rowHeight).stroke();
  [5, 6].forEach((index) => vLine(colX[index], rowY, rowY + rowHeight));
  drawTextInCell(doc, "Total", left, rowY, colX[5] - left - 4, rowHeight, { size: 7.5, bold: true, align: "right" });
  drawTextInCell(doc, totalUndertime >= 60 ? String(Math.floor(totalUndertime / 60)) : "", colX[5], rowY, colWidths[5], rowHeight, { size: 7.5, bold: true });
  drawTextInCell(doc, totalUndertime > 0 ? String(totalUndertime % 60) : "", colX[6], rowY, colWidths[6], rowHeight, { size: 7.5, bold: true });
  rowY += rowHeight;

  const statementTop = rowY + 18;
  doc.font("Helvetica-Oblique").fontSize(6.5);
  doc.text("I certify on my honor that the above is a true and correct report of the", left + 6, statementTop, { width: width - 12, align: "left" });
  doc.text("hours of work performed, record of which was made daily at the time", left + 6, statementTop + 8, { width: width - 12, align: "left" });
  doc.text("of arrival and departure from office.", left + 6, statementTop + 16, { width: width - 12, align: "left" });

  doc.moveTo(left + 12, statementTop + 36).lineTo(right - 12, statementTop + 36).stroke();
  doc.font("Helvetica-Bold").fontSize(8.5);
  doc.text(name, left + 12, statementTop + 28, { width: width - 24, align: "center" });

  doc.font("Helvetica-Oblique").fontSize(7);
  doc.text("VERIFIED as to the prescribed office hours:", left + 6, statementTop + 50, { width: width - 12, align: "left" });

  doc.moveTo(left + 12, statementTop + 74).lineTo(right - 12, statementTop + 74).stroke();
  doc.font("Helvetica-Bold").fontSize(8);
  doc.text("HR OFFICER", left + 12, statementTop + 66, { width: width - 24, align: "center" });
  doc.font("Helvetica-Oblique").fontSize(7);
  doc.text("In Charge", left + 12, statementTop + 76, { width: width - 24, align: "center" });

  doc.font("Helvetica-Bold").fontSize(7);
  doc.text("(SEE INSTRUCTION ON BACK)", left + 12, statementTop + 90, { width: width - 24, align: "center" });
};

const getRequesterCampusScope = async (requesterId) => {
  const requester = await User.findByPk(requesterId, {
    attributes: ["id", "role", "campus"]
  });

  if (!requester) {
    return { requester: null, isHr: false, campus: "" };
  }

  const requesterRole = String(requester.role || "").trim().toLowerCase();
  const requesterCampus = String(requester.campus || "").trim().toLowerCase();

  return {
    requester,
    isHr: requesterRole === "hr",
    campus: requesterCampus
  };
};

export const uploadAttendanceRecords = async (req, res) => {
  try {
    const requesterScope = await getRequesterCampusScope(req.user.id);

    if (!requesterScope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    if (!req.file) {
      return res.status(400).json({ message: "Attendance CSV file is required." });
    }

    const csvContent = fs.readFileSync(req.file.path, "utf8");
    const lines = csvContent
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    if (lines.length < 1) {
      return res.status(400).json({ message: "Attendance file must include at least one row." });
    }

    const delimiter = detectDelimiter(lines[0]);
    const firstLineCells = parseDelimitedLine(lines[0], delimiter);
    const includesHeader = hasHeaderRow(firstLineCells);

    const headerIndexes = includesHeader ? resolveHeaderIndexes(firstLineCells) : {};
    const indexes = {
      employeeBiometricId: includesHeader
        ? (headerIndexes.employeeBiometricId >= 0 ? headerIndexes.employeeBiometricId : 0)
        : 0,
      employeeName: includesHeader ? headerIndexes.employeeName : -1,
      attendanceDate: includesHeader
        ? (headerIndexes.attendanceDate >= 0 ? headerIndexes.attendanceDate : 1)
        : 1,
      timeIn: includesHeader ? headerIndexes.timeIn : 2,
      timeOut: includesHeader ? headerIndexes.timeOut : -1,
      remarks: includesHeader ? headerIndexes.remarks : -1
    };

    if (indexes.attendanceDate < 0) {
      return res.status(400).json({
        message: "Unable to resolve attendance date column. Expected date in the second column or a date header."
      });
    }

    if (includesHeader && indexes.employeeBiometricId !== 0) {
      return res.status(400).json({
        message: "Invalid file format. The first column must be the biometric employee ID."
      });
    }

    const parsedRows = [];
    let skippedRows = 0;
    const startRowIndex = includesHeader ? 1 : 0;

    for (let rowIndex = startRowIndex; rowIndex < lines.length; rowIndex += 1) {
      const rowCells = parseDelimitedLine(lines[rowIndex], delimiter);
      const employeeBiometricId = String(rowCells[indexes.employeeBiometricId] || "").trim();
      const employeeName = indexes.employeeName >= 0 ? String(rowCells[indexes.employeeName] || "").trim() : "";
      const rawDateValue = String(rowCells[indexes.attendanceDate] || "").trim();
      const rawTimeIn = indexes.timeIn >= 0 ? String(rowCells[indexes.timeIn] || "").trim() : "";
      const rawTimeOut = indexes.timeOut >= 0 ? String(rowCells[indexes.timeOut] || "").trim() : "";

      const rawDateTimeValue = includesHeader
        ? `${rawDateValue} ${rawTimeIn}`.trim()
        : String(rowCells[1] || "").trim();

      const combinedDateTime = extractDateAndTimeFromDateTime(rawDateTimeValue);
      const dateColumnParts = extractDateTimeParts(rawDateValue);
      const timeInParts = extractDateTimeParts(rawTimeIn);
      const timeOutParts = extractDateTimeParts(rawTimeOut);

      const attendanceDate =
        combinedDateTime.dateOnly ||
        dateColumnParts.dateOnly ||
        (includesHeader ? timeInParts.dateOnly : null) ||
        (includesHeader ? timeOutParts.dateOnly : null) ||
        toDateOnly(rawDateValue) ||
        (includesHeader ? toDateOnly(rawTimeIn) : null) ||
        (includesHeader ? toDateOnly(rawTimeOut) : null);

      if (!employeeBiometricId || !attendanceDate) {
        skippedRows += 1;
        continue;
      }

      parsedRows.push({
        employeeBiometricId,
        employeeNameFromFile: employeeName || null,
        attendanceDate,
        timeIn: rawTimeIn || null,
        timeOut: rawTimeOut || null,
        timeCandidates: [
          combinedDateTime.timeOnly,
          includesHeader ? dateColumnParts.timeText : null,
          includesHeader ? timeInParts.timeText : extractDateTimeParts(String(rowCells[2] || "").trim()).timeText,
          includesHeader ? timeOutParts.timeText : null
        ].filter((value) => String(value || "").trim().length > 0),
        remarks: indexes.remarks >= 0 ? String(rowCells[indexes.remarks] || "").trim() : null,
        sourceFileName: req.file.originalname,
        uploadedBy: req.user.id
      });
    }

    if (parsedRows.length === 0) {
      return res.status(400).json({ message: "No valid attendance rows found in uploaded file." });
    }

    const uniqueBiometricIds = Array.from(new Set(parsedRows.map((row) => row.employeeBiometricId)));

    const userWhere = {
      employeeBiometricId: {
        [Op.in]: uniqueBiometricIds
      }
    };

    if (requesterScope.isHr) {
      userWhere.campus = requesterScope.campus;
    }

    let users = await User.findAll({
      where: userWhere,
      attributes: ["id", "employeeBiometricId", "CompleteName"]
    });

    const needsIdentityFallback = parsedRows.some((row) => {
      const hasExactBiometricMatch = users.some((user) =>
        String(user.employeeBiometricId || "").trim() === row.employeeBiometricId
      );

      return !hasExactBiometricMatch && (
        Boolean(row.employeeNameFromFile) || /^\d+$/.test(row.employeeBiometricId)
      );
    });

    if (needsIdentityFallback) {
      const fallbackWhere = { role: { [Op.ne]: "admin" } };

      if (requesterScope.isHr) {
        fallbackWhere.campus = requesterScope.campus;
      }

      const nameMatchUsers = await User.findAll({
        where: fallbackWhere,
        attributes: ["id", "employeeBiometricId", "CompleteName"]
      });
      const uniqueUsers = new Map(users.concat(nameMatchUsers).map((user) => [Number(user.id), user]));
      users = Array.from(uniqueUsers.values());
    }

    const userByBiometricId = new Map(
      users.map((user) => [String(user.employeeBiometricId).trim(), user])
    );

    const consolidatedRows = new Map();
    const unmatchedBiometricIds = new Set();

    parsedRows.forEach((row) => {
      const matchedUser = userByBiometricId.get(row.employeeBiometricId)
        || resolveEmployeeMatch({
          candidateBiometricId: row.employeeBiometricId,
          candidateName: row.employeeNameFromFile,
          users
        });

      if (!matchedUser) {
        unmatchedBiometricIds.add(row.employeeBiometricId);
      }

      const key = `${row.employeeBiometricId}::${row.attendanceDate}`;

      if (!consolidatedRows.has(key)) {
        consolidatedRows.set(key, {
          employeeBiometricId: row.employeeBiometricId,
          employeeName: matchedUser?.CompleteName || row.employeeNameFromFile || `ID ${row.employeeBiometricId}`,
          attendanceDate: row.attendanceDate,
          remarks: row.remarks,
          sourceFileName: row.sourceFileName,
          matchedUserId: matchedUser?.id || null,
          uploadedBy: row.uploadedBy,
          timeCandidates: []
        });
      }

      const consolidated = consolidatedRows.get(key);

      if (!consolidated.remarks && row.remarks) {
        consolidated.remarks = row.remarks;
      }

      consolidated.timeCandidates.push(...(row.timeCandidates || []));
    });

    const rowsToUpsert = Array.from(consolidatedRows.values()).map((row) => {
      const slots = assignDailyTimeSlots(row.timeCandidates);

      return {
        employeeBiometricId: row.employeeBiometricId,
        employeeName: row.employeeName,
        attendanceDate: row.attendanceDate,
        amTimeIn: slots.amTimeIn,
        amTimeOut: slots.amTimeOut,
        noonTimeOut: slots.noonTimeOut,
        pmTimeIn: slots.pmTimeIn,
        noonTimeIn: slots.noonTimeIn,
        pmTimeOut: slots.pmTimeOut,
        eveningTimeIn: slots.eveningTimeIn,
        eveningTimeOut: slots.eveningTimeOut,
        timeIn: slots.timeIn,
        timeOut: slots.timeOut,
        remarks: row.remarks,
        sourceFileName: row.sourceFileName,
        matchedUserId: row.matchedUserId,
        uploadedBy: row.uploadedBy
      };
    });

    if (rowsToUpsert.length === 0) {
      return res.status(400).json({ message: "No valid attendance rows found in uploaded file." });
    }

    const existingRecords = await AttendanceRecord.findAll({
      where: {
        [Op.or]: rowsToUpsert.map((row) => ({
          employeeBiometricId: row.employeeBiometricId,
          attendanceDate: row.attendanceDate
        }))
      }
    });

    const existingByKey = new Map();

    existingRecords.forEach((record) => {
      const key = `${record.employeeBiometricId}::${record.attendanceDate}`;

      if (!existingByKey.has(key)) {
        existingByKey.set(key, record);
      }
    });

    let insertedCount = 0;
    let updatedCount = 0;
    let duplicateCount = 0;

    for (const row of rowsToUpsert) {
      const key = `${row.employeeBiometricId}::${row.attendanceDate}`;
      const existing = existingByKey.get(key);

      if (existing) {
        const incomingTimeCandidates = [
          row.amTimeIn,
          row.amTimeOut,
          row.noonTimeOut,
          row.pmTimeIn,
          row.noonTimeIn,
          row.pmTimeOut,
          row.eveningTimeIn,
          row.eveningTimeOut,
          row.timeIn,
          row.timeOut
        ].filter(Boolean);
        const incomingContainsMidnightPunch = incomingTimeCandidates.some((value) => toTimeSeconds(value) === 0);
        const incomingContainsActualPunch = incomingTimeCandidates.some((value) => {
          const seconds = toTimeSeconds(value);
          return Number.isFinite(seconds) && seconds > 0;
        });
        const removeLegacyDateOnlyMidnight = existing.amTimeIn === "00:00:00"
          && existing.timeIn === "00:00:00"
          && incomingContainsActualPunch
          && !incomingContainsMidnightPunch;
        const existingTimeCandidates = [
          existing.amTimeIn,
          existing.amTimeOut,
          existing.noonTimeOut,
          existing.pmTimeIn,
          existing.noonTimeIn,
          existing.pmTimeOut,
          existing.eveningTimeIn,
          existing.eveningTimeOut,
          existing.timeIn,
          existing.timeOut
        ].filter(Boolean).filter((value) => !removeLegacyDateOnlyMidnight || toTimeSeconds(value) !== 0);
        const mergedSlots = assignDailyTimeSlots([...existingTimeCandidates, ...incomingTimeCandidates]);
        const existingSlots = [
          existing.amTimeIn,
          existing.amTimeOut,
          existing.noonTimeOut,
          existing.pmTimeIn,
          existing.noonTimeIn,
          existing.pmTimeOut,
          existing.eveningTimeIn,
          existing.eveningTimeOut,
          existing.timeIn,
          existing.timeOut
        ];
        const mergedSlotValues = [
          mergedSlots.amTimeIn,
          mergedSlots.amTimeOut,
          mergedSlots.noonTimeOut,
          mergedSlots.pmTimeIn,
          mergedSlots.noonTimeIn,
          mergedSlots.pmTimeOut,
          mergedSlots.eveningTimeIn,
          mergedSlots.eveningTimeOut,
          mergedSlots.timeIn,
          mergedSlots.timeOut
        ];
        const shouldUpdate = existing.matchedUserId !== (row.matchedUserId || existing.matchedUserId)
          || mergedSlotValues.some((value, index) => value !== existingSlots[index])
          || (!existing.remarks && row.remarks);

        if (shouldUpdate) {
          await existing.update({
            ...mergedSlots,
            employeeName: row.matchedUserId ? row.employeeName : existing.employeeName || row.employeeName,
            matchedUserId: row.matchedUserId || existing.matchedUserId,
            remarks: existing.remarks || row.remarks,
            sourceFileName: row.sourceFileName,
            uploadedBy: row.uploadedBy
          });
          updatedCount += 1;
        } else {
          duplicateCount += 1;
        }

        continue;
      }

      await AttendanceRecord.create(row);
      insertedCount += 1;
    }

    res.json({
      message: "Attendance records uploaded successfully.",
      importedCount: insertedCount + updatedCount,
      insertedCount,
      updatedCount,
      duplicateCount,
      skippedCount: skippedRows,
      unmatchedBiometricIds: Array.from(unmatchedBiometricIds)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const toPercent = (value, total) => {
  if (!Number.isFinite(value) || !Number.isFinite(total) || total <= 0) {
    return 0;
  }

  return Number(((value / total) * 100).toFixed(1));
};

const toLocalDateString = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const getMyAttendanceSummary = async (req, res) => {
  try {
    const requesterId = Number(req.user?.id);

    if (!Number.isFinite(requesterId) || requesterId <= 0) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const user = await User.findByPk(requesterId, {
      attributes: ["id", "CompleteName", "employeeBiometricId", "role", "shiftSchedule", "flexiTime", "campus", "officialTime"]
    });

    if (!user) {
      return res.status(404).json({ message: "User account not found." });
    }

    const officialTimeResolved = resolveUserOfficialTime(user, await getOfficialTimeConfig());
    const officialTime = officialTimeResolved.schedule;

    const now = new Date();
    const monthRaw = Array.isArray(req.query.month) ? req.query.month[0] : req.query.month;
    const yearRaw = Array.isArray(req.query.year) ? req.query.year[0] : req.query.year;

    const month = monthRaw !== undefined ? Number(monthRaw) : now.getMonth() + 1;
    const year = yearRaw !== undefined ? Number(yearRaw) : now.getFullYear();

    const hasValidMonth = Number.isInteger(month) && month >= 1 && month <= 12;
    const hasValidYear = Number.isInteger(year) && year >= 1900 && year <= 9999;

    if (!hasValidMonth || !hasValidYear) {
      return res.status(400).json({ message: "Please provide valid month (1-12) and year (YYYY)." });
    }

    const monthStart = new Date(year, month - 1, 1);
    const monthEnd = new Date(year, month, 0);
    const monthEndLimit = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const rangeEnd = monthStart.getTime() <= monthEndLimit.getTime() ? new Date(Math.min(monthEnd.getTime(), monthEndLimit.getTime())) : monthEnd;

    const whereConditions = [{ matchedUserId: requesterId }];
    const normalizedBiometricId = String(user.employeeBiometricId || "").trim();

    if (normalizedBiometricId) {
      whereConditions.push({ employeeBiometricId: normalizedBiometricId });
    }

    const records = await AttendanceRecord.findAll({
      where: {
        [Op.and]: [
          {
            attendanceDate: {
              [Op.between]: [
                toLocalDateString(monthStart),
                toLocalDateString(rangeEnd)
              ]
            }
          },
          {
            [Op.or]: whereConditions
          }
        ]
      },
      attributes: [
        "attendanceDate", "remarks", "amTimeIn", "timeIn", "noonTimeIn", "pmTimeIn",
        "amTimeOut", "noonTimeOut", "pmTimeOut", "eveningTimeIn", "eveningTimeOut", "timeOut"
      ]
    });

    // Expected workdays follow the employee's official time, so rest days of a
    // compressed work week (e.g. Fridays) are never counted as absences.
    const workDays = countWorkDays(officialTime, toLocalDateString(monthStart), toLocalDateString(rangeEnd));
    const summaryCounts = buildAttendanceSummary({
      userCreatedAt: records.length === 0 ? rangeEnd : null,
      records,
      monthStart,
      rangeEnd,
      workDays,
      flexiTime: user.flexiTime,
      shiftSchedule: user.shiftSchedule,
      officialTime
    });
    const repeatedLatePattern = detectRepeatedLatePattern({ lateDays: summaryCounts.lateDays });

    if (
      String(user.role || "").toLowerCase() === "staff" &&
      month === now.getMonth() + 1 &&
      year === now.getFullYear()
    ) {
      const analysisEndUtc = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
      const analysisStartUtc = new Date(analysisEndUtc.getTime());
      analysisStartUtc.setUTCDate(analysisStartUtc.getUTCDate() - 29);
      const analysisRecords = await AttendanceRecord.findAll({
        where: {
          [Op.and]: [
            {
              attendanceDate: {
                [Op.between]: [
                  analysisStartUtc.toISOString().slice(0, 10),
                  analysisEndUtc.toISOString().slice(0, 10)
                ]
              }
            },
            { [Op.or]: whereConditions }
          ]
        },
        attributes: ["attendanceDate"]
      });
      const anomaly = detectAttendanceAnomaly({
        attendanceDates: analysisRecords.map((record) => record.attendanceDate),
        analysisStartUtc,
        analysisEndUtc,
        workDays: officialTime.workDays
      });

      if (anomaly.isAnomalous) {
        const deduplicationKey = `attendance-anomaly:${requesterId}:${year}-${String(month).padStart(2, "0")}`;
        const notificationMessage = `${anomaly.reason} This is an automated alert for your awareness, not a finding of misconduct. Please review your attendance records or contact HR if you believe this is incorrect.`;
        const [notification] = await StaffNotification.findOrCreate({
          where: { deduplicationKey },
          defaults: {
            userId: requesterId,
            type: "attendance_anomaly",
            title: "Attendance pattern needs review",
            message: notificationMessage,
            deduplicationKey
          }
        });

        await notification.update({ message: notificationMessage });
      }
    }

    if (String(user.role || "").toLowerCase() === "staff" && repeatedLatePattern.detected) {
      const deduplicationKey = `repeated-late:${requesterId}:${year}-${String(month).padStart(2, "0")}`;
      const [notification] = await StaffNotification.findOrCreate({
        where: { deduplicationKey },
        defaults: {
          userId: requesterId,
          type: "repeated_late",
          title: "Repeated late arrivals detected",
          message: repeatedLatePattern.message,
          deduplicationKey
        }
      });

      await notification.update({ message: repeatedLatePattern.message });
    }

    if (
      String(user.role || "").toLowerCase() === "staff" &&
      hasExceededAbsenceLimit({
        absentDays: summaryCounts.absentDays,
        expectedWorkDays: workDays
      })
    ) {
      const deduplicationKey = `absence-limit:${requesterId}:${year}-${String(month).padStart(2, "0")}`;
      const notificationMessage = buildAbsenceAlertMessage({
        completeName: user.CompleteName,
        absentDays: summaryCounts.absentDays,
        lateDays: summaryCounts.lateDays
      });

      const [notification] = await StaffNotification.findOrCreate({
        where: { deduplicationKey },
        defaults: {
          userId: requesterId,
          type: "absence_limit",
          title: "Attendance absence limit reached",
          message: notificationMessage,
          deduplicationKey
        }
      });

      await notification.update({ message: notificationMessage });
    }

    return res.json({
      summary: {
        month,
        year,
        monthLabel: monthStart.toLocaleString("en-US", { month: "long", year: "numeric" }),
        flexiTime: Boolean(user.flexiTime),
        shiftSchedule: user.shiftSchedule || "",
        lateGraceMinutes: officialTime.graceMinutes,
        officialTime: officialTimePayload(officialTimeResolved),
        expectedWorkDays: workDays,
        presentDays: summaryCounts.presentDays,
        undertimeMinutes: summaryCounts.undertimeMinutes || 0,
        undertimeDays: summaryCounts.undertimeDays || 0,
        onTimeDays: summaryCounts.onTimeDays,
        lateDays: summaryCounts.lateDays,
        repeatedLatePattern,
        absentDays: summaryCounts.absentDays,
        presentPercent: toPercent(summaryCounts.onTimeDays + summaryCounts.lateDays, workDays),
        onTimePercent: toPercent(summaryCounts.onTimeDays, workDays),
        latePercent: toPercent(summaryCounts.lateDays, workDays),
        absentPercent: toPercent(summaryCounts.absentDays, workDays)
      }
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

export const getMyAttendanceNotifications = async (req, res) => {
  try {
    const userId = Number(req.user?.id);

    if (!Number.isFinite(userId) || userId <= 0) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const notifications = await StaffNotification.findAll({
      where: { userId },
      attributes: ["id", "type", "title", "message", "isRead", "createdAt"],
      order: [["createdAt", "DESC"]],
      limit: 30
    });
    const unreadCount = notifications.filter((notification) => !notification.isRead).length;

    return res.json({ notifications, unreadCount });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

export const markAttendanceNotificationRead = async (req, res) => {
  try {
    const userId = Number(req.user?.id);
    const notificationId = Number(req.params.notificationId);

    if (!Number.isFinite(userId) || userId <= 0) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const notification = await StaffNotification.findOne({
      where: { id: notificationId, userId }
    });

    if (!notification) {
      return res.status(404).json({ message: "Notification not found." });
    }

    await notification.update({ isRead: true });
    return res.json({ message: "Notification marked as read." });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

export const getAttendanceEmployees = async (req, res) => {
  try {
    const requesterScope = await getRequesterCampusScope(req.user.id);

    if (!requesterScope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");

    const usersWhere = {
      role: {
        [Op.ne]: "admin"
      }
    };

    if (requesterScope.isHr) {
      usersWhere.campus = requesterScope.campus;
    }

    const users = await User.findAll({
      where: usersWhere,
      attributes: ["id", "CompleteName", "email", "role", "employeeBiometricId", "department"],
      order: [["CompleteName", "ASC"]]
    });

    const scopedUserIds = users.map((user) => Number(user.id)).filter((id) => Number.isFinite(id));
    const scopedBiometricIds = users
      .map((user) => String(user.employeeBiometricId || "").trim())
      .filter((id) => id.length > 0);

    let attendanceSummaries = [];

    if (!requesterScope.isHr || scopedUserIds.length > 0) {
      attendanceSummaries = await AttendanceRecord.findAll({
        where: requesterScope.isHr
          ? {
            matchedUserId: {
              [Op.in]: scopedUserIds
            }
          }
          : {
            matchedUserId: {
              [Op.ne]: null
            }
          },
        attributes: [
          "matchedUserId",
          [fn("COUNT", col("id")), "recordCount"],
          [fn("MAX", col("attendanceDate")), "latestAttendanceDate"]
        ],
        group: ["matchedUserId"]
      });
    }

    let biometricSummaries = [];

    if (!requesterScope.isHr || scopedBiometricIds.length > 0) {
      biometricSummaries = await AttendanceRecord.findAll({
        where: requesterScope.isHr
          ? {
            matchedUserId: null,
            employeeBiometricId: {
              [Op.in]: scopedBiometricIds
            }
          }
          : {
            matchedUserId: null,
            employeeBiometricId: {
              [Op.ne]: null
            }
          },
        attributes: [
          "employeeBiometricId",
          [fn("COUNT", col("id")), "recordCount"],
          [fn("MAX", col("attendanceDate")), "latestAttendanceDate"]
        ],
        group: ["employeeBiometricId"]
      });
    }

    const summaryByUserId = new Map(
      attendanceSummaries.map((item) => [
        Number(item.matchedUserId),
        {
          recordCount: Number(item.get("recordCount")) || 0,
          latestAttendanceDate: item.get("latestAttendanceDate") || null
        }
      ])
    );

    const summaryByBiometricId = new Map(
      biometricSummaries.map((item) => [
        String(item.employeeBiometricId || "").trim(),
        {
          recordCount: Number(item.get("recordCount")) || 0,
          latestAttendanceDate: item.get("latestAttendanceDate") || null
        }
      ])
    );

    const employees = users.map((user) => {
      const matchedSummary = summaryByUserId.get(Number(user.id));
      const biometricSummary = summaryByBiometricId.get(String(user.employeeBiometricId || "").trim());
      const latestAttendanceDate = [matchedSummary?.latestAttendanceDate, biometricSummary?.latestAttendanceDate]
        .filter(Boolean)
        .map((date) => String(date).slice(0, 10))
        .sort()
        .at(-1) || null;
      const recordCount = (matchedSummary?.recordCount || 0) + (biometricSummary?.recordCount || 0);

      return {
        id: user.id,
        completeName: user.CompleteName,
        email: user.email,
        role: user.role,
        employeeBiometricId: user.employeeBiometricId,
        department: user.department || "Unassigned",
        recordCount,
        latestAttendanceDate
      };
    });

    res.json({ employees });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const getAttendanceByEmployee = async (req, res) => {
  try {
    const requesterScope = await getRequesterCampusScope(req.user.id);

    if (!requesterScope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    res.set("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.set("Pragma", "no-cache");
    res.set("Expires", "0");

    const userId = Number(req.params.userId);

    if (!Number.isFinite(userId) || userId <= 0) {
      return res.status(400).json({ message: "Invalid employee ID." });
    }

    const user = await User.findByPk(userId, {
      attributes: ["id", "CompleteName", "email", "role", "employeeBiometricId", "campus", "shiftSchedule", "flexiTime", "officialTime"]
    });

    if (!user) {
      return res.status(404).json({ message: "Employee not found." });
    }

    const officialTimeResolved = resolveUserOfficialTime(user, await getOfficialTimeConfig());
    const officialTime = officialTimeResolved.schedule;
    const usesFlexibleArrival = Boolean(user.flexiTime || officialTime.flexibleUntil);

    if (requesterScope.isHr) {
      const employeeCampus = String(user.campus || "").trim().toLowerCase();

      if (!employeeCampus || employeeCampus !== requesterScope.campus) {
        return res.status(403).json({ message: "You can only view attendance within your assigned campus." });
      }
    }

    const whereConditions = [
      {
        matchedUserId: user.id
      }
    ];

    const normalizedBiometricId = String(user.employeeBiometricId || "").trim();

    if (normalizedBiometricId) {
      whereConditions.push({
        employeeBiometricId: normalizedBiometricId
      });
    }

    const records = await AttendanceRecord.findAll({
      where: {
        [Op.or]: whereConditions
      },
      attributes: [
        "id",
        "attendanceDate",
        "amTimeIn",
        "amTimeOut",
        "noonTimeOut",
        "pmTimeIn",
        "noonTimeIn",
        "pmTimeOut",
        "eveningTimeIn",
        "eveningTimeOut",
        "timeIn",
        "timeOut",
        "remarks",
        "sourceFileName"
      ],
      order: [["attendanceDate", "DESC"]]
    });

    const attendanceDatesForReview = Array.from(new Set(
      records.map((record) => String(record.attendanceDate || "").slice(0, 10)).filter(Boolean)
    ));
    let comparisonRecords = [];

    if (attendanceDatesForReview.length > 0) {
      let comparisonScope = {};

      if (requesterScope.isHr) {
        const campusUsers = await User.findAll({
          where: {
            campus: user.campus,
            role: { [Op.ne]: "admin" }
          },
          attributes: ["id", "employeeBiometricId"]
        });
        const campusUserIds = campusUsers.map((campusUser) => Number(campusUser.id));
        const campusBiometricIds = campusUsers
          .map((campusUser) => String(campusUser.employeeBiometricId || "").trim())
          .filter(Boolean);
        const campusRecordFilters = [];

        if (campusUserIds.length > 0) {
          campusRecordFilters.push({ matchedUserId: { [Op.in]: campusUserIds } });
        }

        if (campusBiometricIds.length > 0) {
          campusRecordFilters.push({ employeeBiometricId: { [Op.in]: campusBiometricIds } });
        }

        comparisonScope = campusRecordFilters.length > 0 ? { [Op.or]: campusRecordFilters } : null;
      }

      if (comparisonScope !== null) {
        comparisonRecords = await AttendanceRecord.findAll({
          where: {
            [Op.and]: [
              { attendanceDate: { [Op.in]: attendanceDatesForReview } },
              ...(requesterScope.isHr ? [comparisonScope] : [])
            ]
          },
          attributes: [
            "id", "matchedUserId", "employeeBiometricId", "attendanceDate", "amTimeIn", "amTimeOut",
            "noonTimeOut", "noonTimeIn", "pmTimeIn", "pmTimeOut", "eveningTimeIn", "eveningTimeOut", "timeIn", "timeOut"
          ]
        });
      }
    }

    const fakeAttendanceChecks = detectSharedPunchPatterns(records, comparisonRecords);
    const fakeAttendanceCheckByRecordId = new Map(
      fakeAttendanceChecks.map((check) => [Number(check.recordId), check])
    );
    const scheduleInconsistencies = detectSuddenScheduleInconsistencies(records);

    const recordsWithTimeInChecks = records.map((record) => {
      const plainRecord = record.toJSON();
      const timeInCheck = detectSuspiciousTimeIn({
        timeIn: plainRecord.amTimeIn || plainRecord.timeIn,
        shiftSchedule: formatClock12(scheduleOnDate(officialTime, plainRecord.attendanceDate).timeIn)
      });
      const suddenScheduleInconsistency = scheduleInconsistencies.get(Number(plainRecord.id)) || {
        detected: false,
        baselineTimeIn: null,
        actualTimeIn: null,
        deviationMinutes: null,
        reason: null
      };
      const fakeAttendanceReview = fakeAttendanceCheckByRecordId.get(Number(plainRecord.id)) || {
        flagged: false,
        matchingEmployees: 0,
        reason: null
      };

      return {
        ...plainRecord,
        suspiciousTimeIn: timeInCheck,
        suddenScheduleInconsistency,
        fakeAttendanceReview,
        possibleTimeTheftReview: buildPossibleTimeTheftReview({
          suspiciousTimeIn: timeInCheck,
          suddenScheduleInconsistency,
          fakeAttendanceReview,
          flexiTime: usesFlexibleArrival
        }),
        officialTimeCheck: evaluateAttendanceRecord(officialTime, plainRecord)
      };
    });

    const analysisEndUtc = new Date();
    analysisEndUtc.setUTCHours(0, 0, 0, 0);
    const analysisStartUtc = new Date(analysisEndUtc.getTime());
    analysisStartUtc.setUTCDate(analysisStartUtc.getUTCDate() - 29);
    const attendanceDates = records.map((record) => record.attendanceDate);

    res.json({
      employee: {
        id: user.id,
        completeName: user.CompleteName,
        email: user.email,
        role: user.role,
        employeeBiometricId: user.employeeBiometricId,
        shiftSchedule: user.shiftSchedule,
        flexiTime: usesFlexibleArrival,
        officialTime: officialTimePayload(officialTimeResolved)
      },
      records: recordsWithTimeInChecks,
      aiInsight: detectAttendanceAnomaly({ attendanceDates, analysisStartUtc, analysisEndUtc, workDays: officialTime.workDays })
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const exportCscForm48 = async (req, res) => {
  try {
    const requesterScope = await getRequesterCampusScope(req.user.id);

    if (!requesterScope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const monthRaw = Array.isArray(req.query.month) ? req.query.month[0] : req.query.month;
    const yearRaw = Array.isArray(req.query.year) ? req.query.year[0] : req.query.year;

    if (monthRaw === undefined || yearRaw === undefined) {
      return res.status(400).json({ message: "Month and year are required for export." });
    }

    const requestedMonth = Number(monthRaw);
    const requestedYear = Number(yearRaw);
    const requestedEmployeeId = req.query.employeeId ? Number(req.query.employeeId) : null;

    const hasValidMonth = Number.isInteger(requestedMonth) && requestedMonth >= 1 && requestedMonth <= 12;
    const hasValidYear = Number.isInteger(requestedYear) && requestedYear >= 1900 && requestedYear <= 9999;

    if (!hasValidMonth || !hasValidYear) {
      return res.status(400).json({ message: "Please provide valid month (1-12) and year (YYYY)." });
    }

    const monthText = String(requestedMonth).padStart(2, "0");
    const targetYearMonth = `${requestedYear}-${monthText}`;

    const usersWhere = {
      role: {
        [Op.ne]: "admin"
      }
    };

    if (requesterScope.isHr) {
      usersWhere.campus = requesterScope.campus;
    }

    const users = await User.findAll({
      where: usersWhere,
      attributes: ["id", "employeeBiometricId", "CompleteName", "campus", "officialTime"],
      order: [["CompleteName", "ASC"]]
    });
    const officialTimeConfig = await getOfficialTimeConfig();
    const officialTimeByUserId = new Map(
      users.map((user) => [Number(user.id), resolveUserOfficialTime(user, officialTimeConfig).schedule])
    );

    const excludedEmployeeNames = new Set([
      "xian ca",
      "christian i cabrera",
      "xian cabrera"
    ]);

    const filteredUsers = users.filter((user) => {
      const normalizedName = String(user.CompleteName || "").trim().toLowerCase();
      return !excludedEmployeeNames.has(normalizedName)
        && (!requestedEmployeeId || Number(user.id) === requestedEmployeeId);
    });

    if (requestedEmployeeId && filteredUsers.length === 0) {
      return res.status(404).json({ message: "Employee not found or unavailable for export." });
    }

    const userIds = filteredUsers.map((user) => Number(user.id)).filter((id) => Number.isFinite(id));
    const biometricIds = filteredUsers
      .map((user) => String(user.employeeBiometricId || "").trim())
      .filter((id) => id.length > 0);

    const scopedFilters = [];

    if (userIds.length > 0) {
      scopedFilters.push({
        matchedUserId: {
          [Op.in]: userIds
        }
      });
    }

    if (biometricIds.length > 0) {
      scopedFilters.push({
        employeeBiometricId: {
          [Op.in]: biometricIds
        }
      });
    }

    // A date range (rather than YEAR()/MONTH()) is portable across SQL
    // dialects and lets the database use the attendanceDate index.
    const lastDayOfMonth = new Date(Date.UTC(requestedYear, requestedMonth, 0)).getUTCDate();
    const monthYearCondition = {
      attendanceDate: {
        [Op.between]: [`${targetYearMonth}-01`, `${targetYearMonth}-${String(lastDayOfMonth).padStart(2, "0")}`]
      }
    };

    const attendanceRecordConditions = [monthYearCondition];

    if (requesterScope.isHr && scopedFilters.length > 0) {
      attendanceRecordConditions.push({ [Op.or]: scopedFilters });
    }

    const attendanceRecords = !requesterScope.isHr || scopedFilters.length > 0
      ? await AttendanceRecord.findAll({
        where: { [Op.and]: attendanceRecordConditions },
        order: [
          ["employeeName", "ASC"],
          ["attendanceDate", "ASC"],
          ["employeeBiometricId", "ASC"]
        ]
      })
      : [];
    const monthlyRecords = attendanceRecords.filter((record) => String(record.attendanceDate || "").slice(0, 7) === targetYearMonth);
    const exportEmployees = filteredUsers.map((user) => ({
      id: user.id,
      employeeBiometricId: user.employeeBiometricId,
      employeeName: user.CompleteName
    }));
    const registeredBiometricIds = new Set(
      exportEmployees
        .map((employee) => normalizeBiometricKey(employee.employeeBiometricId))
        .filter(Boolean)
    );
    const selectedBiometricKey = normalizeBiometricKey(filteredUsers[0]?.employeeBiometricId);
    const idOnlyRecords = monthlyRecords.filter((record) => {
      const biometricKey = normalizeBiometricKey(record.employeeBiometricId);
      return biometricKey && !registeredBiometricIds.has(biometricKey) && !Number(record.matchedUserId)
        && (!requestedEmployeeId || biometricKey === selectedBiometricKey);
    });
    // Names for every account (admins included), so a DTR whose logs were
    // never linked to an employee still prints the name rather than an ID.
    const nameDirectory = (await User.findAll({ attributes: ["id", "employeeBiometricId", "CompleteName"] }))
      .map((user) => ({ id: user.id, employeeBiometricId: user.employeeBiometricId, employeeName: user.CompleteName }));
    const allGroups = buildCscForm48Groups({
      employees: exportEmployees,
      records: [...monthlyRecords, ...idOnlyRecords],
      yearMonth: targetYearMonth,
      nameDirectory
    });
    // A single-employee export only contains that employee's form.
    const groups = requestedEmployeeId
      ? allGroups.filter((group) => Number(group.employeeId) === requestedEmployeeId
        || (selectedBiometricKey && normalizeBiometricKey(group.employeeBiometricId) === selectedBiometricKey))
      : allGroups;

    if (groups.length === 0) {
      return res.status(404).json({
        message: `No attendance records found for ${targetYearMonth}. Choose the month containing the uploaded records.`
      });
    }

    const nameSlug = (value) => String(value || "")
      .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
    const singleName = groups.length === 1 ? nameSlug(groups[0].employeeName) : "";
    const fileName = `csc-form-48-${targetYearMonth}${singleName ? `-${singleName}` : ""}.pdf`;
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("Content-Type", "application/pdf");
    // "inline" lets the browser show the PDF in a tab instead of downloading it.
    res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);

    const doc = new PDFDocument({ size: "A4", margin: 32 });
    doc.pipe(res);

    for (let index = 0; index < groups.length; index += 2) {
      if (index > 0) {
        doc.addPage();
      }

      const leftGroup = groups[index];
      const rightGroup = groups[index + 1];
      const pageWidth = doc.page.width;
      const margin = doc.page.margins.left;
      const gap = 24;
      const formWidth = (pageWidth - margin * 2 - gap) / 2;
      const formY = doc.page.margins.top;

      if (leftGroup) {
        const leftOfficialTime = officialTimeByUserId.get(Number(leftGroup.employeeId)) || officialTimeConfig.default;
        const leftRows = buildDayRows(leftGroup.records, leftGroup.yearMonth, leftOfficialTime);
        const leftMonthLabel = getMonthLabel(leftGroup.yearMonth);

        drawCscForm48(doc, {
          x: margin,
          y: formY,
          width: formWidth,
          employeeName: leftGroup.employeeName,
          employeeBiometricId: leftGroup.employeeBiometricId,
          monthLabel: leftMonthLabel,
          rows: leftRows,
          officialHours: describeFormOfficialHours(leftOfficialTime)
        });
      }

      if (rightGroup) {
        const rightOfficialTime = officialTimeByUserId.get(Number(rightGroup.employeeId)) || officialTimeConfig.default;
        const rightRows = buildDayRows(rightGroup.records, rightGroup.yearMonth, rightOfficialTime);
        const rightMonthLabel = getMonthLabel(rightGroup.yearMonth);

        drawCscForm48(doc, {
          x: margin + formWidth + gap,
          y: formY,
          width: formWidth,
          employeeName: rightGroup.employeeName,
          employeeBiometricId: rightGroup.employeeBiometricId,
          monthLabel: rightMonthLabel,
          rows: rightRows,
          officialHours: describeFormOfficialHours(rightOfficialTime)
        });
      }
    }

    doc.end();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
