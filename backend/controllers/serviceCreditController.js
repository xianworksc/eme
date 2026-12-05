import { Op } from "sequelize";
import User from "../models/User.js";
import LeaveRecord from "../models/LeaveRecord.js";
import AttendanceRecord from "../models/AttendanceRecord.js";
import CompensatoryCredit from "../models/CompensatoryCredit.js";
import { normalizeCampusValue } from "./accountingController.js";
import { getOfficialTimeConfig, resolveUserOfficialTime } from "../utils/officialTimeService.js";
import { describeOfficialTime } from "../utils/officialTime.js";
import { getServiceCreditSettings } from "../utils/organizationSettingsService.js";
import {
  COC_BALANCE_CAP,
  COC_DAY_TYPES,
  COC_MONTHLY_CAP,
  CTO_MAX_CONSECUTIVE_DAYS,
  buildCocLedger,
  cocCreditHours,
  SERVICE_CREDIT_LEAVE_TYPES,
  chargesServiceCredits,
  hoursPerDayOf,
  isCocCovered,
  isRangeEntry,
  sanitizeCocEntry,
  sanitizeServiceCreditRange,
  suggestCocFromAttendance,
  suggestedDayType
} from "../utils/serviceCredits.js";

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const EMPLOYEE_ATTRIBUTES = ["id", "CompleteName", "email", "employeeBiometricId", "campus", "department", "position", "employeeCategory", "officialTime", "role", "isBanned"];

/** Local date (Philippines, UTC+8) as YYYY-MM-DD. */
export const todayInManila = (now = new Date()) => new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);

const monthRange = (month) => {
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, "0")}` };
};

const getRequester = (req) => User.findByPk(req.user?.id, { attributes: ["id", "role", "campus"] });

/** Admin: every office (or the requested one). HR: own office only. */
const resolveScope = async (req, requestedOffice) => {
  const requester = await getRequester(req);
  if (!requester || !["admin", "hr"].includes(requester.role)) return { status: 403, message: "Admin or HR access required." };
  const requested = normalizeCampusValue(requestedOffice);
  if (requester.role === "hr") {
    const own = normalizeCampusValue(requester.campus);
    if (!own) return { status: 403, message: "Your HR account has no office assigned." };
    if (requested && requested !== "all" && requested !== own) return { status: 403, message: "HR can only manage their own office." };
    return { requester, campus: own };
  }
  return { requester, campus: requested && requested !== "all" ? requested : null };
};

const loadEmployee = async (req, userId) => {
  const scope = await resolveScope(req);
  if (scope.status) return scope;
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) return { status: 400, message: "Choose an employee." };
  const employee = await User.findByPk(id, { attributes: EMPLOYEE_ATTRIBUTES });
  if (!employee || employee.role === "admin" || (scope.campus && normalizeCampusValue(employee.campus) !== scope.campus)) {
    return { status: 404, message: "Employee not found in your office." };
  }
  return { ...scope, employee };
};

const serializeEntry = (entry) => {
  const value = entry.toJSON ? entry.toJSON() : entry;
  return {
    id: value.id,
    workDate: String(value.workDate).slice(0, 10),
    endDate: value.endDate ? String(value.endDate).slice(0, 10) : null,
    days: value.days === null || value.days === undefined ? null : Number(value.days),
    dayType: value.dayType,
    hoursRendered: Number(value.hoursRendered || 0),
    authority: value.authority || "",
    activity: value.activity || "",
    createdAt: value.createdAt,
    updatedAt: value.updatedAt
  };
};

// A leave that uses service credits: CTO, or vacation/sick/emergency/other
// leave filed with pay.
const serializeCto = (leave) => ({
  id: leave.id,
  leaveType: leave.leaveType,
  payType: leave.payType || "with_pay",
  startDate: String(leave.startDate).slice(0, 10),
  endDate: String(leave.endDate).slice(0, 10),
  startDayFraction: Number(leave.startDayFraction ?? 1),
  endDayFraction: Number(leave.endDayFraction ?? 1),
  status: leave.status,
  reason: leave.reason || ""
});

const loadCredits = async (userIds) => {
  const [entries, ctoLeaves] = await Promise.all([
    CompensatoryCredit.findAll({ where: { userId: { [Op.in]: userIds } }, order: [["workDate", "ASC"], ["id", "ASC"]] }),
    LeaveRecord.findAll({
      where: { userId: { [Op.in]: userIds }, leaveType: { [Op.in]: SERVICE_CREDIT_LEAVE_TYPES } },
      order: [["startDate", "ASC"], ["id", "ASC"]]
    })
  ]);
  const byUser = new Map(userIds.map((id) => [id, { entries: [], ctoLeaves: [] }]));
  entries.forEach((entry) => byUser.get(entry.userId)?.entries.push(serializeEntry(entry)));
  ctoLeaves
    .filter((record) => chargesServiceCredits({ leaveType: record.leaveType, payType: record.payType }))
    .forEach((record) => byUser.get(record.userId)?.ctoLeaves.push(serializeCto(record)));
  return byUser;
};

/** Everything the service credit screens show for one employee. */
const employeeCredits = ({ employee, schedule, entries, ctoLeaves, asOf }) => {
  const ledger = buildCocLedger({ entries, ctoLeaves, schedule, asOf });
  const month = asOf.slice(0, 7);
  return {
    employee: {
      id: employee.id,
      name: employee.CompleteName,
      biometricId: employee.employeeBiometricId || "",
      office: employee.campus || "",
      position: employee.position || "",
      category: employee.employeeCategory || "regular",
      covered: isCocCovered(employee.employeeCategory)
    },
    officialTime: { label: describeOfficialTime(schedule), hoursPerDay: hoursPerDayOf(schedule), workDays: schedule.workDays },
    asOf,
    summary: {
      balance: ledger.balance,
      balanceDays: Number((ledger.balance / hoursPerDayOf(schedule)).toFixed(2)),
      earnedThisMonth: ledger.grantedByMonth[month] || 0,
      monthRoom: Math.max(0, COC_MONTHLY_CAP - (ledger.grantedByMonth[month] || 0)),
      balanceRoom: Math.max(0, COC_BALANCE_CAP - ledger.balance),
      expiringThisYear: ledger.expiringThisYear,
      earned: ledger.earned,
      used: ledger.used,
      expired: ledger.expired,
      forfeited: ledger.forfeited,
      uncovered: ledger.uncovered
    },
    lots: ledger.lots,
    usages: ledger.usages.map((usage) => ({ ...usage, reason: ctoLeaves.find((leave) => leave.id === usage.leaveId)?.reason || "" })),
    rejectedCto: ctoLeaves.filter((leave) => leave.status === "rejected")
  };
};

export const RULES = {
  monthlyCap: COC_MONTHLY_CAP,
  balanceCap: COC_BALANCE_CAP,
  ctoMaxConsecutiveDays: CTO_MAX_CONSECUTIVE_DAYS,
  dayTypes: Object.entries(COC_DAY_TYPES).map(([id, type]) => ({ id, ...type }))
};

/** GET /api/service-credits/employees?office= — balances for the employee list. */
export const listServiceCreditEmployees = async (req, res) => {
  try {
    const scope = await resolveScope(req, req.query.office);
    if (scope.status) return res.status(scope.status).json({ message: scope.message });
    const where = { role: { [Op.ne]: "admin" } };
    if (scope.campus) where.campus = scope.campus;
    const users = (await User.findAll({ where, attributes: EMPLOYEE_ATTRIBUTES, order: [["CompleteName", "ASC"]] }))
      .filter((user) => !user.isBanned);
    const config = await getOfficialTimeConfig();
    const credits = await loadCredits(users.map((user) => user.id));
    const asOf = todayInManila();
    const employees = users.map((user) => {
      const schedule = resolveUserOfficialTime(user, config).schedule;
      const { entries, ctoLeaves } = credits.get(user.id);
      const ledger = buildCocLedger({ entries, ctoLeaves, schedule, asOf });
      return {
        id: user.id,
        name: user.CompleteName,
        biometricId: user.employeeBiometricId || "",
        office: user.campus || "",
        position: user.position || "",
        category: user.employeeCategory || "regular",
        covered: isCocCovered(user.employeeCategory),
        balance: ledger.balance,
        expiringThisYear: ledger.expiringThisYear,
        earnedThisMonth: ledger.grantedByMonth[asOf.slice(0, 7)] || 0
      };
    });
    res.set("Cache-Control", "no-store");
    const { serviceCredits: settings } = await getServiceCreditSettings();
    return res.json({ asOf, rules: RULES, entryMethod: settings.entryMethod, office: scope.campus || "all", employees });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to load service credits." });
  }
};

/** GET /api/service-credits?userId= — one employee's COC ledger and CTO. */
export const getServiceCredits = async (req, res) => {
  try {
    const found = await loadEmployee(req, req.query.userId);
    if (found.status) return res.status(found.status).json({ message: found.message });
    const schedule = resolveUserOfficialTime(found.employee, await getOfficialTimeConfig()).schedule;
    const { entries, ctoLeaves } = (await loadCredits([found.employee.id])).get(found.employee.id);
    res.set("Cache-Control", "no-store");
    return res.json({ rules: RULES, ...employeeCredits({ employee: found.employee, schedule, entries, ctoLeaves, asOf: todayInManila() }) });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to load service credits." });
  }
};

/** GET /api/service-credits/me — the signed-in employee's own credits. */
export const getMyServiceCredits = async (req, res) => {
  try {
    const employee = await User.findByPk(req.user?.id, { attributes: EMPLOYEE_ATTRIBUTES });
    if (!employee) return res.status(401).json({ message: "Unauthorized request." });
    const schedule = resolveUserOfficialTime(employee, await getOfficialTimeConfig()).schedule;
    const { entries, ctoLeaves } = (await loadCredits([employee.id])).get(employee.id);
    res.set("Cache-Control", "no-store");
    return res.json({ rules: RULES, ...employeeCredits({ employee, schedule, entries, ctoLeaves, asOf: todayInManila() }) });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to load your service credits." });
  }
};

/** GET /api/service-credits/suggestions?userId=&month= — overtime seen in the DTR. */
export const suggestServiceCredits = async (req, res) => {
  try {
    const found = await loadEmployee(req, req.query.userId);
    if (found.status) return res.status(found.status).json({ message: found.message });
    const month = String(req.query.month || "").trim();
    if (!MONTH_PATTERN.test(month)) return res.status(400).json({ message: "Month must use YYYY-MM format." });
    const { employee } = found;
    if (!employee.employeeBiometricId) return res.json({ month, suggestions: [], message: "This employee has no biometric ID, so there is no DTR to check." });
    const schedule = resolveUserOfficialTime(employee, await getOfficialTimeConfig()).schedule;
    const { start, end } = monthRange(month);
    const [records, recorded] = await Promise.all([
      AttendanceRecord.findAll({
        where: { employeeBiometricId: String(employee.employeeBiometricId).trim(), attendanceDate: { [Op.between]: [start, end] } },
        order: [["attendanceDate", "ASC"]]
      }),
      // Entries overlapping the month (a date range can start before it).
      CompensatoryCredit.findAll({ where: { userId: employee.id, workDate: { [Op.lte]: end } }, attributes: ["workDate", "endDate"] })
    ]);
    const recordedDates = [];
    recorded.forEach((entry) => {
      const from = String(entry.workDate).slice(0, 10);
      const to = entry.endDate ? String(entry.endDate).slice(0, 10) : from;
      if (to < start) return;
      for (const cursor = new Date(`${from}T00:00:00.000Z`); cursor.toISOString().slice(0, 10) <= to; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
        recordedDates.push(cursor.toISOString().slice(0, 10));
      }
    });
    const suggestions = suggestCocFromAttendance({
      records: records.map((record) => record.toJSON()),
      schedule,
      recordedDates
    }).map((item) => ({ ...item, creditHours: cocCreditHours(item.hoursRendered, item.dayType) }));
    res.set("Cache-Control", "no-store");
    return res.json({ month, officialTime: describeOfficialTime(schedule), suggestions });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to read the DTR." });
  }
};

const saveEntry = async (req, res, existing) => {
  const found = await loadEmployee(req, existing ? existing.userId : req.body?.userId);
  if (found.status) return res.status(found.status).json({ message: found.message });
  const { employee, requester } = found;
  if (!isCocCovered(employee.employeeCategory)) {
    return res.status(400).json({ message: "Only regular (permanent, temporary or casual) employees earn COC. Job order and contract of service workers are not covered by CSC-DBM JC No. 2, s. 2004." });
  }
  const schedule = resolveUserOfficialTime(employee, await getOfficialTimeConfig()).schedule;
  // New entries follow Settings ▸ Service Credits (date range or overtime
  // hours); an existing entry is edited the way it was saved.
  const { serviceCredits: settings } = await getServiceCreditSettings();
  const isRange = existing ? isRangeEntry(existing) : settings.entryMethod === "date_range";
  let value;
  if (isRange) {
    const range = sanitizeServiceCreditRange(req.body, { today: todayInManila() });
    if (range.errors.length) return res.status(400).json({ message: range.errors.join(" "), errors: range.errors });
    value = {
      workDate: range.value.workDate,
      endDate: range.value.endDate,
      days: range.value.days,
      dayType: "service_days",
      hoursRendered: Number((range.value.days * hoursPerDayOf(schedule)).toFixed(2)),
      authority: range.value.authority,
      activity: range.value.details
    };
  } else {
    const single = sanitizeCocEntry(req.body, { today: todayInManila() });
    if (single.value.dayType === "service_days") single.errors.push("Choose the type of day (workday, weekend/day off or holiday).");
    if (single.errors.length) return res.status(400).json({ message: single.errors.join(" "), errors: single.errors });
    value = { ...single.value, endDate: null, days: null };
  }
  const start = value.workDate;
  const end = value.endDate || value.workDate;
  const others = await CompensatoryCredit.findAll({
    where: { userId: employee.id, ...(existing ? { id: { [Op.ne]: existing.id } } : {}) },
    attributes: ["id", "workDate", "endDate"]
  });
  const overlap = others.find((other) => {
    const otherStart = String(other.workDate).slice(0, 10);
    const otherEnd = other.endDate ? String(other.endDate).slice(0, 10) : otherStart;
    return otherStart <= end && otherEnd >= start;
  });
  if (overlap) {
    return res.status(400).json({ message: `Service credits are already recorded for ${String(overlap.workDate).slice(0, 10)}${overlap.endDate && String(overlap.endDate).slice(0, 10) !== String(overlap.workDate).slice(0, 10) ? ` to ${String(overlap.endDate).slice(0, 10)}` : ""}. Edit that entry instead.` });
  }

  let entry;
  if (existing) {
    entry = await existing.update({ ...value, updatedBy: requester.id });
  } else {
    entry = await CompensatoryCredit.create({ ...value, userId: employee.id, campus: employee.campus || null, recordedBy: requester.id, updatedBy: requester.id });
  }
  // Return the recomputed ledger so the screen shows granted / forfeited hours.
  const { entries, ctoLeaves } = (await loadCredits([employee.id])).get(employee.id);
  const credits = employeeCredits({ employee, schedule, entries, ctoLeaves, asOf: todayInManila() });
  const lot = credits.lots.find((item) => item.id === entry.id);
  const perDay = hoursPerDayOf(schedule);
  const amount = (hours) => (isRange ? `${Number((hours / perDay).toFixed(2))} day(s) (${hours} h)` : `${hours} COC hours`);
  const message = lot && lot.forfeited > 0
    ? `Saved. ${amount(lot.granted)} of ${amount(lot.credit)} granted; ${amount(lot.forfeited)} forfeited: ${lot.forfeitReason}`
    : isRange
      ? `Saved: ${amount(lot ? lot.granted : value.hoursRendered)} of service credits.`
      : `Saved: ${amount(lot ? lot.granted : value.hoursRendered)} earned.`;
  return res.status(existing ? 200 : 201).json({ message, entry: serializeEntry(entry), rules: RULES, ...credits });
};

/** POST /api/service-credits { userId, workDate, dayType, hoursRendered, authority, activity } */
export const createServiceCredit = async (req, res) => {
  try {
    return await saveEntry(req, res, null);
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to save COC." });
  }
};

/** PUT /api/service-credits/:id */
export const updateServiceCredit = async (req, res) => {
  try {
    const existing = await CompensatoryCredit.findByPk(Number(req.params.id));
    if (!existing) return res.status(404).json({ message: "COC entry not found." });
    return await saveEntry(req, res, existing);
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to save COC." });
  }
};

/** DELETE /api/service-credits/:id — refused if approved CTO would lose its COC. */
export const deleteServiceCredit = async (req, res) => {
  try {
    const existing = await CompensatoryCredit.findByPk(Number(req.params.id));
    if (!existing) return res.status(404).json({ message: "COC entry not found." });
    const found = await loadEmployee(req, existing.userId);
    if (found.status) return res.status(found.status).json({ message: found.message });
    const { employee } = found;
    const schedule = resolveUserOfficialTime(employee, await getOfficialTimeConfig()).schedule;
    const { entries, ctoLeaves } = (await loadCredits([employee.id])).get(employee.id);
    const before = buildCocLedger({ entries, ctoLeaves, schedule });
    const after = buildCocLedger({ entries: entries.filter((entry) => entry.id !== existing.id), ctoLeaves, schedule });
    if (after.uncovered > before.uncovered + 0.001) {
      return res.status(400).json({ message: "This COC is already used by CTO. Remove or reject that CTO in Leave Tracking first." });
    }
    await existing.destroy();
    const remaining = entries.filter((entry) => entry.id !== existing.id);
    return res.json({ message: "COC entry deleted.", rules: RULES, ...employeeCredits({ employee, schedule, entries: remaining, ctoLeaves, asOf: todayInManila() }) });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to delete COC." });
  }
};

export { suggestedDayType };
