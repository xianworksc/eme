// Service credits for government employees: Compensatory Overtime Credits
// (COC) and Compensatory Time-Off (CTO). Pure helpers (no database access).
//
// Basis: CSC-DBM Joint Circular No. 2, s. 2004 ("Non-monetary Remuneration
// for Overtime Services Rendered") as amended by CSC-DBM JC No. 2-A, s. 2005,
// and the DBM Manual on Position Classification and Compensation, ch. 3.
//
//  • Coverage: chief of division and below with permanent, temporary or
//    casual status (regular plantilla employees here). Job order and contract
//    of service workers are not government employees and earn none.
//  • COC = overtime hours × 1.0 on workdays, × 1.5 on weekends, holidays and
//    scheduled days off. Overtime needs prior authority (an office order).
//  • At most 40 hours of COC a month, and the unused balance can never be more
//    than 120 hours; COC beyond either limit is forfeited.
//  • COC is used as time-off within the year earned until the end of the
//    next year (JC 2-A); unused COC then lapses. Not convertible to cash, not
//    added to vacation/sick leave, cannot offset tardiness or undertime.
//  • CTO is taken in blocks of 4 or 8 hours (half or whole day; a compressed
//    week uses half/whole of its longer day) and at most 5 consecutive days
//    per availment, with prior approval. A CTO day is paid in full.

import { isWorkDay, requiredMinutesPerDay, requiredMinutesOn, evaluateWorkDay, punchesOf, workedMinutesOf, parseClock } from "./officialTime.js";

export const COC_MONTHLY_CAP = 40;
export const COC_BALANCE_CAP = 120;
export const CTO_MAX_CONSECUTIVE_DAYS = 5;
export const COC_DAY_TYPES = Object.freeze({
  workday: { label: "Workday (beyond official time)", multiplier: 1 },
  rest_day: { label: "Weekend / scheduled day off", multiplier: 1.5 },
  holiday: { label: "Holiday", multiplier: 1.5 },
  // COC the employee already had before it was kept in this system (from
  // the Certificate of COC Earned / leave card). Entered in COC hours, dated
  // when it was earned (that sets its expiry); not subject to the monthly
  // limit again, but still to the 120-hour balance.
  beginning_balance: { label: "Beginning balance (carried over)", multiplier: 1, carriedOver: true },
  // Service credits entered as the date range they were earned: one day of
  // credit per day served, in the employee's official hours a day.
  service_days: { label: "Service credits (date range)", multiplier: 1 }
});
export const SERVICE_CREDIT_MAX_RANGE_DAYS = 31;

// How admin/HR enter service credits (Settings ▸ Service Credits), for the
// whole organization. Entries saved the other way keep counting and are
// edited in their own form.
export const SERVICE_CREDIT_SETTINGS_KEY = "serviceCreditSettings";
export const SERVICE_CREDIT_ENTRY_METHODS = Object.freeze({
  date_range: "Date range (days): the dates earned, days counted automatically, and the details",
  overtime_hours: "Overtime hours (COC): date, type of day, hours rendered (×1 or ×1.5) and office order, with DTR suggestions"
});
export const DEFAULT_SERVICE_CREDIT_SETTINGS = Object.freeze({ entryMethod: "date_range" });
export const normalizeServiceCreditSettings = (raw) => ({
  entryMethod: Object.hasOwn(SERVICE_CREDIT_ENTRY_METHODS, raw?.entryMethod) ? raw.entryMethod : DEFAULT_SERVICE_CREDIT_SETTINGS.entryMethod
});
/** Whether an entry was saved as a date range (otherwise as overtime hours). */
export const isRangeEntry = (entry) => entry?.dayType === "service_days";
export const COC_BEGINNING_BALANCE_MAX = 120;
export const COC_COVERED_CATEGORIES = ["regular"];

// Leave filed "with pay" that is paid from the service credit balance, like
// CTO. Wellness, maternity and paternity leave have their own entitlements
// and do not use service credits.
export const CHARGED_LEAVE_TYPES = ["annual", "sick", "emergency", "other"];
export const SERVICE_CREDIT_LEAVE_TYPES = ["cto", ...CHARGED_LEAVE_TYPES];
/** Whether a leave record uses service credits (CTO, or charged leave with pay). */
export const chargesServiceCredits = (leave) => {
  const type = String(leave?.leaveType || "cto");
  if (type === "cto") return true;
  return CHARGED_LEAVE_TYPES.includes(type) && String(leave?.payType || "with_pay") === "with_pay";
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const dateOnly = (value) => String(value || "").slice(0, 10);

export const isValidDate = (value) => {
  if (!DATE_PATTERN.test(String(value || ""))) return false;
  const [year, month, day] = String(value).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

/** Whether an employee category earns COC. */
export const isCocCovered = (employeeCategory) => COC_COVERED_CATEGORIES.includes(String(employeeCategory || "regular").toLowerCase());

/** Hours of one CTO day: the employee's official hours a day (8 by default). */
export const hoursPerDayOf = (schedule) => {
  const minutes = requiredMinutesPerDay(schedule);
  return minutes > 0 ? round2(minutes / 60) : 8;
};

/** COC credit for overtime hours on a type of day. */
export const cocCreditHours = (hoursRendered, dayType) => {
  const multiplier = COC_DAY_TYPES[dayType]?.multiplier ?? 1;
  return round2(Math.max(0, Number(hoursRendered) || 0) * multiplier);
};

/** Last day COC earned on `workDate` can be used: Dec 31 of the next year. */
export const cocExpiry = (workDate) => `${Number(dateOnly(workDate).slice(0, 4)) + 1}-12-31`;

/** Workday / rest day for a date in the employee's schedule. */
export const suggestedDayType = (schedule, date) => (isWorkDay(schedule, date) ? "workday" : "rest_day");

const eachDate = (start, end, fn) => {
  const from = new Date(`${dateOnly(start)}T00:00:00.000Z`);
  const to = new Date(`${dateOnly(end || start)}T00:00:00.000Z`);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return;
  for (const cursor = new Date(from); cursor <= to; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    fn(cursor.toISOString().slice(0, 10), cursor);
  }
};

/**
 * Workdays and hours of a CTO (a leave record of type "cto"). Rest days in
 * the range are not counted.
 */
export const ctoUsage = (leave, schedule) => {
  const start = dateOnly(leave.startDate);
  const end = dateOnly(leave.endDate || start);
  const startFraction = Number(leave.startDayFraction ?? 1);
  const endFraction = Number(leave.endDayFraction ?? 1);
  let days = 0;
  let hours = 0;
  eachDate(start, end, (key, date) => {
    if (!isWorkDay(schedule, date)) return;
    let fraction = 1;
    if (start === end) fraction = Math.min(startFraction, endFraction);
    else if (key === start) fraction = startFraction;
    else if (key === end) fraction = endFraction;
    days += fraction;
    // That day's official hours (they can differ by day, e.g. a half-day Saturday).
    const minutes = requiredMinutesOn(schedule, date);
    hours += fraction * (minutes > 0 ? minutes / 60 : hoursPerDayOf(schedule));
  });
  return { days: round2(days), hours: round2(hours) };
};

/**
 * The COC ledger, processed in date order:
 *  1. lots past their expiry lapse,
 *  2. COC earned that day is granted up to the monthly (40 h) and balance
 *     (120 h) limits, the rest forfeited,
 *  3. CTO taken that day uses the oldest lots first.
 *
 * entries:   [{ id, workDate, dayType, hoursRendered, authority, activity }]
 * ctoLeaves: [{ id, startDate, endDate, startDayFraction, endDayFraction, status }]
 *            (approved and pending; pending ones reserve the hours)
 * asOf:      "YYYY-MM-DD" — lots expiring before this date are lapsed.
 */
export const buildCocLedger = ({ entries = [], ctoLeaves = [], schedule, asOf }) => {
  const events = [];
  entries.forEach((entry) => {
    if (!isValidDate(dateOnly(entry.workDate))) return;
    events.push({ date: dateOnly(entry.workDate), order: 1, kind: "earn", entry });
  });
  ctoLeaves
    .filter((leave) => ["approved", "pending"].includes(String(leave.status || "approved")))
    .forEach((leave) => {
      if (!isValidDate(dateOnly(leave.startDate))) return;
      events.push({ date: dateOnly(leave.startDate), order: 2, kind: "use", leave });
    });
  const idKey = (event) => {
    const id = Number(event.entry?.id ?? event.leave?.id);
    return Number.isFinite(id) ? id : Number.MAX_SAFE_INTEGER;
  };
  events.sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order || idKey(a) - idKey(b));

  const lots = [];
  const usages = [];
  const grantedByMonth = new Map();
  const balanceOf = () => round2(lots.reduce((sum, lot) => sum + (lot.lapsed ? 0 : lot.remaining), 0));
  const lapseBefore = (date) => {
    lots.forEach((lot) => {
      if (!lot.lapsed && lot.expiresOn < date && lot.remaining > 0) {
        lot.lapsed = true;
        lot.expired = lot.remaining;
        lot.remaining = 0;
      }
    });
  };

  for (const event of events) {
    lapseBefore(event.date);
    if (event.kind === "earn") {
      const { entry } = event;
      const credit = cocCreditHours(entry.hoursRendered, entry.dayType);
      const month = event.date.slice(0, 7);
      const carriedOver = Boolean(COC_DAY_TYPES[entry.dayType]?.carriedOver);
      const monthRoom = carriedOver ? Infinity : Math.max(0, COC_MONTHLY_CAP - (grantedByMonth.get(month) || 0));
      const balanceRoom = Math.max(0, COC_BALANCE_CAP - balanceOf());
      const granted = round2(Math.min(credit, monthRoom, balanceRoom));
      if (!carriedOver) grantedByMonth.set(month, round2((grantedByMonth.get(month) || 0) + granted));
      let forfeitReason = "";
      if (granted < credit) {
        forfeitReason = monthRoom <= balanceRoom
          ? `Only ${COC_MONTHLY_CAP} hours of COC can be earned in a month.`
          : `The COC balance cannot be more than ${COC_BALANCE_CAP} hours.`;
      }
      lots.push({
        id: entry.id,
        workDate: event.date,
        dayType: entry.dayType,
        carriedOver,
        endDate: isValidDate(dateOnly(entry.endDate)) ? dateOnly(entry.endDate) : event.date,
        days: entry.days === null || entry.days === undefined ? null : round2(entry.days),
        hoursRendered: round2(entry.hoursRendered),
        multiplier: COC_DAY_TYPES[entry.dayType]?.multiplier ?? 1,
        credit,
        granted,
        forfeited: round2(credit - granted),
        forfeitReason,
        used: 0,
        expired: 0,
        remaining: granted,
        lapsed: false,
        expiresOn: cocExpiry(event.date),
        authority: entry.authority || "",
        activity: entry.activity || ""
      });
    } else {
      const { leave } = event;
      const { days, hours } = ctoUsage(leave, schedule);
      let needed = hours;
      const drawn = [];
      for (const lot of lots) {
        if (needed <= 0) break;
        if (lot.lapsed || lot.remaining <= 0) continue;
        const take = round2(Math.min(lot.remaining, needed));
        lot.remaining = round2(lot.remaining - take);
        lot.used = round2(lot.used + take);
        needed = round2(needed - take);
        drawn.push({ lotId: lot.id, hours: take });
      }
      usages.push({
        leaveId: leave.id,
        leaveType: leave.leaveType || "cto",
        startDate: dateOnly(leave.startDate),
        endDate: dateOnly(leave.endDate || leave.startDate),
        status: leave.status || "approved",
        days,
        hours,
        covered: round2(hours - needed),
        uncovered: round2(needed),
        drawn
      });
    }
  }
  if (asOf) lapseBefore(asOf);

  const sum = (list, key) => round2(list.reduce((total, item) => total + Number(item[key] || 0), 0));
  const balance = balanceOf();
  const year = (asOf || "").slice(0, 4);
  return {
    lots,
    usages,
    balance,
    earned: sum(lots, "granted"),
    forfeited: sum(lots, "forfeited"),
    used: sum(usages, "covered"),
    expired: sum(lots, "expired"),
    uncovered: sum(usages, "uncovered"),
    expiringThisYear: year
      ? round2(lots.filter((lot) => !lot.lapsed && lot.expiresOn === `${year}-12-31`).reduce((total, lot) => total + lot.remaining, 0))
      : 0,
    grantedByMonth: Object.fromEntries(grantedByMonth)
  };
};

/** Balance available on a date (lots lapsed before it excluded). */
export const cocBalanceOn = ({ entries, ctoLeaves, schedule, date }) => {
  // Only what happened up to (and including) that date counts.
  const upTo = (value) => dateOnly(value) <= date;
  return buildCocLedger({
    entries: entries.filter((entry) => upTo(entry.workDate)),
    ctoLeaves: ctoLeaves.filter((leave) => upTo(leave.startDate)),
    schedule,
    asOf: date
  }).balance;
};

/**
 * Checks a CTO before it is saved. `otherCtoLeaves` are the employee's other
 * approved/pending CTOs; returns a list of problems (empty = allowed).
 */
export const validateCtoRequest = ({ leave, entries = [], otherCtoLeaves = [], schedule, employeeCategory }) => {
  const errors = [];
  if (!isCocCovered(employeeCategory)) {
    errors.push("Only regular (permanent, temporary or casual) employees earn COC and can take CTO. Job order and contract of service workers are not covered.");
    return errors;
  }
  const fractions = [Number(leave.startDayFraction ?? 1), Number(leave.endDayFraction ?? 1)];
  if (fractions.some((value) => value !== 1 && value !== 0.5)) {
    errors.push("CTO is taken in blocks of 4 or 8 hours: choose a half or whole day.");
  }
  const { days } = ctoUsage(leave, schedule);
  if (days <= 0) errors.push("The CTO dates have no workdays in the employee's official time.");
  let workdays = 0;
  eachDate(leave.startDate, leave.endDate, (key, date) => { if (isWorkDay(schedule, date)) workdays += 1; });
  if (workdays > CTO_MAX_CONSECUTIVE_DAYS) {
    errors.push(`CTO can be taken for at most ${CTO_MAX_CONSECUTIVE_DAYS} consecutive workdays at a time.`);
  }
  const shortfall = serviceCreditShortfall({ leave, entries, otherLeaves: otherCtoLeaves, schedule, what: "this CTO" });
  if (shortfall) errors.push(shortfall);
  return errors;
};

/**
 * "" when the employee's service credits cover `leave` (CTO or charged leave
 * with pay), otherwise the problem. The whole ledger is compared with and
 * without the leave: it must not leave this or any later leave without
 * enough credits (credits earned after the leave date do not count).
 * `otherLeaves` are the employee's other leaves that use service credits.
 */
export const serviceCreditShortfall = ({ leave, entries = [], otherLeaves = [], schedule, what = "this leave" }) => {
  if (!["approved", "pending"].includes(String(leave.status || "approved"))) return "";
  const { hours } = ctoUsage(leave, schedule);
  if (hours <= 0) return "";
  const others = otherLeaves.filter((other) => other.id !== leave.id && ["approved", "pending"].includes(String(other.status || "approved")));
  const without = buildCocLedger({ entries, ctoLeaves: others, schedule });
  const withThis = buildCocLedger({ entries, ctoLeaves: [...others, { ...leave, id: leave.id ?? "new", status: leave.status || "approved" }], schedule });
  if (withThis.uncovered <= without.uncovered + 0.001) return "";
  const start = dateOnly(leave.startDate);
  const perDay = hoursPerDayOf(schedule);
  const available = Math.max(0, Math.min(
    cocBalanceOn({ entries, ctoLeaves: others, schedule, date: start }),
    round2(hours - (withThis.uncovered - without.uncovered))
  ));
  const asDays = (value) => `${round2(value / perDay)} day${round2(value / perDay) === 1 ? "" : "s"} (${round2(value)} h)`;
  return `Not enough service credits: ${what} needs ${asDays(hours)} but only ${asDays(available)} ${round2(available / perDay) === 1 ? "is" : "are"} available on ${start}.`;
};

/**
 * Checks leave filed with pay that is paid from service credits (vacation,
 * sick, emergency or other leave). Returns a list of problems (empty =
 * allowed); HR can file the days without credits as leave without pay.
 */
export const validateChargedLeaveRequest = ({ leave, entries = [], otherLeaves = [], schedule, employeeCategory }) => {
  if (!chargesServiceCredits(leave)) return [];
  if (!["approved", "pending"].includes(String(leave.status || "approved"))) return [];
  const withoutPay = "File it as leave without pay instead.";
  if (!isCocCovered(employeeCategory)) {
    return [`Leave with pay is paid from service credits, and job order and contract of service workers have none. ${withoutPay}`];
  }
  const { days } = ctoUsage(leave, schedule);
  if (days <= 0) return ["The leave dates have no workdays in the employee's official time."];
  const shortfall = serviceCreditShortfall({ leave, entries, otherLeaves, schedule });
  return shortfall ? [`${shortfall} ${withoutPay}`] : [];
};

/** Calendar days from `start` to `end`, inclusive (0 if invalid). */
export const serviceDaysBetween = (start, end) => {
  if (!isValidDate(dateOnly(start)) || !isValidDate(dateOnly(end)) || dateOnly(end) < dateOnly(start)) return 0;
  const from = Date.parse(`${dateOnly(start)}T00:00:00.000Z`);
  const to = Date.parse(`${dateOnly(end)}T00:00:00.000Z`);
  return Math.round((to - from) / 86400000) + 1;
};

/**
 * Validates service credits entered as a date range: the dates earned, the
 * days (computed: every day in the range) and the details of the service.
 * Returns { value: { workDate, endDate, days, details, authority }, errors }.
 */
export const sanitizeServiceCreditRange = (raw = {}, { today } = {}) => {
  const errors = [];
  const startDate = dateOnly(raw.startDate ?? raw.workDate);
  const endDate = dateOnly(raw.endDate || startDate);
  if (!isValidDate(startDate)) errors.push("Enter the first date the service credits were earned.");
  else if (!isValidDate(endDate)) errors.push("Enter the last date the service credits were earned.");
  else if (endDate < startDate) errors.push("The end date cannot be before the start date.");
  else if (today && endDate > today) errors.push("Service credits can only be recorded for service already rendered.");
  const days = serviceDaysBetween(startDate, endDate);
  if (days > SERVICE_CREDIT_MAX_RANGE_DAYS) errors.push(`Enter at most ${SERVICE_CREDIT_MAX_RANGE_DAYS} days at a time.`);
  const details = String(raw.details ?? raw.activity ?? "").trim();
  if (!details) errors.push("Enter the details of the service (activity, office order or reference).");
  else if (details.length > 500) errors.push("The details can be at most 500 characters.");
  const authority = String(raw.authority || "").trim();
  if (authority.length > 120) errors.push("The reference can be at most 120 characters.");
  return { value: { workDate: startDate, endDate, days, details, authority }, errors };
};

/** Validates a COC entry from the form. Returns { value, errors }. */
export const sanitizeCocEntry = (raw = {}, { today } = {}) => {
  const errors = [];
  const workDate = dateOnly(raw.workDate);
  if (!isValidDate(workDate)) errors.push("Enter the date the overtime was rendered.");
  else if (today && workDate > today) errors.push("COC can only be recorded for overtime already rendered.");
  const dayType = String(raw.dayType || "");
  if (!COC_DAY_TYPES[dayType]) errors.push("Choose the type of day (workday, weekend/day off, holiday or beginning balance).");
  const carriedOver = Boolean(COC_DAY_TYPES[dayType]?.carriedOver);
  const hoursRendered = Number(raw.hoursRendered);
  const what = carriedOver ? "COC hours" : "Hours rendered";
  if (!Number.isFinite(hoursRendered) || hoursRendered <= 0) errors.push(`${what} must be more than 0.`);
  else if (carriedOver && hoursRendered > COC_BEGINNING_BALANCE_MAX) errors.push(`A beginning balance cannot be more than ${COC_BEGINNING_BALANCE_MAX} hours (the COC balance limit).`);
  else if (!carriedOver && hoursRendered > 24) errors.push("Hours rendered cannot be more than 24 in a day.");
  else if (Math.round(hoursRendered * 100) !== hoursRendered * 100) errors.push(`${what} can have at most 2 decimals.`);
  const authority = String(raw.authority || "").trim();
  if (!authority) {
    errors.push(carriedOver
      ? "Enter the basis of the beginning balance (e.g. the Certificate of COC Earned or leave card)."
      : "Enter the office order or authority for the overtime (COC needs prior authority).");
  }
  else if (authority.length > 120) errors.push("The authority reference can be at most 120 characters.");
  const activity = String(raw.activity || "").trim();
  if (activity.length > 500) errors.push("The activity can be at most 500 characters.");
  return {
    value: { workDate, dayType, hoursRendered: round2(hoursRendered), authority, activity: activity || null },
    errors
  };
};

/**
 * Overtime seen in the DTR for a month, as starting points for COC entries:
 * time worked on rest days, and time after the expected departure on
 * workdays (at least 30 minutes, in half hours). Dates that already have a COC
 * entry are left out. HR still confirms each one with its office order.
 */
export const suggestCocFromAttendance = ({ records = [], schedule, recordedDates = [] }) => {
  const taken = new Set(recordedDates.map(dateOnly));
  const suggestions = [];
  const seen = new Set();
  for (const record of records) {
    const date = dateOnly(record.attendanceDate);
    if (!isValidDate(date) || taken.has(date) || seen.has(date)) continue;
    const { arrival, departure } = punchesOf(record);
    if (!isWorkDay(schedule, date)) {
      const minutes = workedMinutesOf(record);
      const hours = Math.floor(minutes / 30) / 2;
      if (hours >= 0.5) {
        seen.add(date);
        suggestions.push({ workDate: date, dayType: "rest_day", hoursRendered: hours, arrival, departure, note: "Worked on a rest day" });
      }
      continue;
    }
    const day = evaluateWorkDay(schedule, { arrival, departure, date });
    const departureMinutes = parseClock(departure);
    const expected = parseClock(day?.expectedDeparture);
    if (!day || departureMinutes === null || expected === null) continue;
    const extra = departureMinutes - expected;
    const hours = Math.floor(extra / 30) / 2;
    if (hours >= 0.5) {
      seen.add(date);
      suggestions.push({
        workDate: date,
        dayType: "workday",
        hoursRendered: hours,
        arrival,
        departure,
        note: day.lateMinutes > 0
          ? `Stayed after ${day.expectedDeparture}; late ${day.lateMinutes} min that day (COC cannot offset tardiness)`
          : `Stayed after ${day.expectedDeparture}`
      });
    }
  }
  return suggestions.sort((a, b) => a.workDate.localeCompare(b.workDate));
};
