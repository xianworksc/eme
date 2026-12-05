import { Op } from "sequelize";
import User from "../models/User.js";
import LeaveRecord from "../models/LeaveRecord.js";
import CompensatoryCredit from "../models/CompensatoryCredit.js";
import { getOfficialTimeConfig, resolveUserOfficialTime } from "../utils/officialTimeService.js";
import {
  SERVICE_CREDIT_LEAVE_TYPES,
  chargesServiceCredits,
  cocBalanceOn,
  ctoUsage,
  hoursPerDayOf,
  isCocCovered,
  validateChargedLeaveRequest,
  validateCtoRequest
} from "../utils/serviceCredits.js";
import {
  WELLNESS_DAYS_PER_YEAR,
  WELLNESS_EFFECTIVE_DATE,
  WELLNESS_FILING_LEAD_DAYS,
  WELLNESS_MAX_CONSECUTIVE_DAYS,
  buildWellnessSummary,
  isLateWellnessFiling,
  validateWellnessRequest
} from "../utils/wellnessLeave.js";

// "cto" = compensatory time-off, paid from the employee's COC balance.
// "wellness" = wellness leave, 5 days a year (CSC MC No. 01, s. 2026).
const LEAVE_TYPES = ["annual", "sick", "emergency", "maternity", "paternity", "other", "cto", "wellness"];
// Leave types that are always with pay.
const ALWAYS_PAID = ["cto", "wellness"];

/** Local date (Philippines, UTC+8) as YYYY-MM-DD. */
const todayInManila = (now = new Date()) => new Date(now.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);

const plainLeave = (leave) => ({
  id: leave.id,
  startDate: String(leave.startDate).slice(0, 10),
  endDate: String(leave.endDate).slice(0, 10),
  startDayFraction: Number(leave.startDayFraction ?? 1),
  endDayFraction: Number(leave.endDayFraction ?? 1),
  status: leave.status
});

/** Wellness leave rules (CSC MC No. 01, s. 2026). Returns an error message or "". */
const checkWellness = async ({ employee, leave, excludeId }) => {
  const [others, config] = await Promise.all([
    LeaveRecord.findAll({ where: { userId: employee.id, leaveType: "wellness", status: { [Op.in]: ["approved", "pending"] } } }),
    getOfficialTimeConfig()
  ]);
  const schedule = resolveUserOfficialTime(employee, config).schedule;
  return validateWellnessRequest({
    leave,
    otherLeaves: others.filter((other) => other.id !== excludeId).map(plainLeave),
    schedule,
    employeeCategory: employee.employeeCategory
  }).join(" ");
};

const WELLNESS_RULES = {
  daysPerYear: WELLNESS_DAYS_PER_YEAR,
  maxConsecutiveDays: WELLNESS_MAX_CONSECUTIVE_DAYS,
  filingLeadDays: WELLNESS_FILING_LEAD_DAYS,
  effectiveDate: WELLNESS_EFFECTIVE_DATE
};

/** An employee's wellness leave for a year. */
const wellnessFor = async (employee, year) => {
  const [leaves, config] = await Promise.all([
    LeaveRecord.findAll({ where: { userId: employee.id, leaveType: "wellness" }, order: [["startDate", "ASC"], ["id", "ASC"]] }),
    getOfficialTimeConfig()
  ]);
  const schedule = resolveUserOfficialTime(employee, config).schedule;
  return buildWellnessSummary({
    leaves: leaves.map((leave) => ({ ...plainLeave(leave), reason: leave.reason })),
    schedule,
    year,
    employeeCategory: employee.employeeCategory,
    asOf: todayInManila()
  });
};

const yearOf = (value) => {
  const year = Number(value || todayInManila().slice(0, 4));
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null;
};
const EMPLOYEE_ATTRIBUTES = ["id", "CompleteName", "email", "role", "campus", "department", "employeeCategory", "officialTime"];

/**
 * CTO rules (CSC-DBM JC No. 2, s. 2004): regular employees only, half or
 * whole days, at most 5 consecutive workdays, and enough COC earned before
 * the date. Returns an error message or "".
 */
const plainCreditLeave = (other) => ({
  id: other.id,
  leaveType: other.leaveType,
  payType: other.payType || "with_pay",
  startDate: String(other.startDate).slice(0, 10),
  endDate: String(other.endDate).slice(0, 10),
  startDayFraction: Number(other.startDayFraction ?? 1),
  endDayFraction: Number(other.endDayFraction ?? 1),
  status: other.status
});

/**
 * Service credits must cover CTO and leave filed with pay (vacation, sick,
 * emergency, other) before it is saved. CTO also follows CSC-DBM JC No. 2,
 * s. 2004 (regular employees only, half or whole days, at most 5
 * consecutive workdays). Returns an error message or "".
 */
const serviceCreditCheck = async ({ employee, leave, excludeId }) => {
  const [entries, others, config] = await Promise.all([
    CompensatoryCredit.findAll({ where: { userId: employee.id } }),
    LeaveRecord.findAll({ where: { userId: employee.id, leaveType: { [Op.in]: SERVICE_CREDIT_LEAVE_TYPES }, status: { [Op.in]: ["approved", "pending"] } } }),
    getOfficialTimeConfig()
  ]);
  const schedule = resolveUserOfficialTime(employee, config).schedule;
  const plainEntries = entries.map((entry) => ({ id: entry.id, workDate: String(entry.workDate).slice(0, 10), dayType: entry.dayType, hoursRendered: Number(entry.hoursRendered) }));
  const otherLeaves = others.filter((other) => other.id !== excludeId).map(plainCreditLeave).filter(chargesServiceCredits);
  const errors = leave.leaveType === "cto"
    ? validateCtoRequest({ leave, entries: plainEntries, otherCtoLeaves: otherLeaves, schedule, employeeCategory: employee.employeeCategory })
    : validateChargedLeaveRequest({ leave, entries: plainEntries, otherLeaves, schedule, employeeCategory: employee.employeeCategory });
  const needed = ctoUsage(leave, schedule);
  return {
    message: errors.join(" "),
    covered: isCocCovered(employee.employeeCategory),
    hoursPerDay: hoursPerDayOf(schedule),
    neededDays: needed.days,
    neededHours: needed.hours,
    // Balance on the first day of the leave, before this leave.
    availableHours: cocBalanceOn({ entries: plainEntries, ctoLeaves: otherLeaves, schedule, date: String(leave.startDate).slice(0, 10) })
  };
};
const checkServiceCredits = async (args) => (await serviceCreditCheck(args)).message;

const LEAVE_STATUSES = ["pending", "approved", "rejected"];
const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const isValidDateOnly = (value) => {
  if (!DATE_ONLY_PATTERN.test(String(value || ""))) return false;
  const [year, month, day] = String(value).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

const getRequester = async (req) => User.findByPk(req.user?.id, {
  attributes: ["id", "role", "campus"]
});

const canAccessEmployee = (requester, employee) => Boolean(
  employee && employee.role !== "admin"
  && (requester.role === "admin" || String(employee.campus || "").toLowerCase() === String(requester.campus || "").toLowerCase())
);

const serializeLeave = (record) => ({
  id: record.id,
  userId: record.userId,
  employeeName: record.employee?.CompleteName || "Employee",
  employeeEmail: record.employee?.email || "",
  department: record.employee?.department || record.employee?.campus || "Unassigned",
  leaveType: record.leaveType,
  startDate: record.startDate,
  endDate: record.endDate,
  status: record.status,
  payType: record.payType || "with_pay",
  startDayFraction: Number(record.startDayFraction ?? 1),
  endDayFraction: Number(record.endDayFraction ?? 1),
  reason: record.reason || "",
  createdAt: record.createdAt
});

export const listLeaveRecords = async (req, res) => {
  try {
    const requester = await getRequester(req);
    if (!requester || !["admin", "hr"].includes(requester.role)) {
      return res.status(403).json({ message: "Admin or HR access required." });
    }

    const where = {};
    const month = String(req.query.month || "").trim();
    if (month) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        return res.status(400).json({ message: "Month must use YYYY-MM format." });
      }
      const [year, monthNumber] = month.split("-").map(Number);
      const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
      where.startDate = { [Op.lte]: `${month}-${String(lastDay).padStart(2, "0")}` };
      where.endDate = { [Op.gte]: `${month}-01` };
    }

    if (req.query.employeeId) where.userId = Number(req.query.employeeId);
    if (req.query.status && LEAVE_STATUSES.includes(req.query.status)) where.status = req.query.status;
    if (requester.role === "hr") where.campus = requester.campus;

    const records = await LeaveRecord.findAll({
      where,
      include: [{ model: User, as: "employee", attributes: ["id", "CompleteName", "email", "department", "campus"] }],
      order: [["startDate", "DESC"], ["id", "DESC"]]
    });

    res.set("Cache-Control", "no-store");
    return res.json({ leaves: records.map(serializeLeave) });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to load leave records." });
  }
};

/**
 * Dry run used by the leave form before saving: does this leave use service
 * credits, how much, and does the employee have enough?
 * POST /api/leaves/credit-check with the same body as POST /api/leaves
 * (plus an optional excludeId when editing).
 */
export const checkLeaveServiceCredits = async (req, res) => {
  try {
    const requester = await getRequester(req);
    if (!requester || !["admin", "hr"].includes(requester.role)) {
      return res.status(403).json({ message: "Admin or HR access required." });
    }
    const userId = Number(req.body?.userId);
    const { leaveType, startDate } = req.body || {};
    const endDate = req.body?.endDate || startDate;
    const status = req.body?.status || "approved";
    if (!Number.isInteger(userId) || !LEAVE_TYPES.includes(leaveType) || !LEAVE_STATUSES.includes(status)
      || !isValidDateOnly(startDate) || !isValidDateOnly(endDate) || endDate < startDate) {
      return res.status(400).json({ message: "Provide an employee, valid leave type, and date range." });
    }
    const employee = await User.findByPk(userId, { attributes: EMPLOYEE_ATTRIBUTES });
    if (!canAccessEmployee(requester, employee)) {
      return res.status(404).json({ message: "Employee not found or unavailable." });
    }
    const payType = !ALWAYS_PAID.includes(leaveType) && req.body?.payType === "without_pay" ? "without_pay" : "with_pay";
    if (!chargesServiceCredits({ leaveType, payType })) {
      return res.json({ charged: false, ok: true, message: "" });
    }
    const excludeId = req.body?.excludeId ? Number(req.body.excludeId) : undefined;
    const leave = {
      id: excludeId,
      leaveType,
      payType,
      startDate,
      endDate,
      startDayFraction: Math.min(1, Math.max(0.25, Number(req.body?.startDayFraction || 1))),
      endDayFraction: Math.min(1, Math.max(0.25, Number(req.body?.endDayFraction || 1))),
      status
    };
    const result = await serviceCreditCheck({ employee, leave, excludeId });
    return res.json({ charged: true, ok: !result.message, ...result });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to check service credits." });
  }
};

export const createLeaveRecord = async (req, res) => {
  try {
    const requester = await getRequester(req);
    if (!requester || !["admin", "hr"].includes(requester.role)) {
      return res.status(403).json({ message: "Admin or HR access required." });
    }

    const userId = Number(req.body?.userId);
    const { leaveType, startDate, endDate } = req.body || {};
    const status = req.body?.status || "approved";
    const reason = String(req.body?.reason || "").trim();
    if (!Number.isInteger(userId) || !LEAVE_TYPES.includes(leaveType) || !LEAVE_STATUSES.includes(status)
      || !isValidDateOnly(startDate) || !isValidDateOnly(endDate) || endDate < startDate) {
      return res.status(400).json({ message: "Provide an employee, valid leave type, status, and date range." });
    }

    const employee = await User.findByPk(userId, { attributes: EMPLOYEE_ATTRIBUTES });
    if (!canAccessEmployee(requester, employee)) {
      return res.status(404).json({ message: "Employee not found or unavailable." });
    }

    const startDayFraction = Math.min(1, Math.max(0.25, Number(req.body?.startDayFraction || 1)));
    const endDayFraction = Math.min(1, Math.max(0.25, Number(req.body?.endDayFraction || 1)));
    // CTO and wellness leave are with full pay.
    const payType = !ALWAYS_PAID.includes(leaveType) && req.body?.payType === "without_pay" ? "without_pay" : "with_pay";
    if (chargesServiceCredits({ leaveType, payType })) {
      const problem = await checkServiceCredits({ employee, leave: { leaveType, payType, startDate, endDate, startDayFraction, endDayFraction, status } });
      if (problem) return res.status(400).json({ message: problem });
    }
    if (leaveType === "wellness") {
      const problem = await checkWellness({ employee, leave: { startDate, endDate, startDayFraction, endDayFraction, status } });
      if (problem) return res.status(400).json({ message: problem });
    }

    const record = await LeaveRecord.create({
      userId,
      campus: employee.campus || requester.campus || "",
      leaveType,
      startDate,
      endDate,
      status,
      payType,
      startDayFraction,
      endDayFraction,
      reason: reason || null,
      recordedBy: requester.id
    });
    record.employee = employee;
    const message = leaveType === "wellness" && isLateWellnessFiling(startDate, todayInManila())
      ? `Leave record added. Wellness leave is normally filed at least ${WELLNESS_FILING_LEAD_DAYS} days ahead; keep this one only for an emergency.`
      : "Leave record added.";
    return res.status(201).json({ message, leave: serializeLeave(record) });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to add leave record." });
  }
};

export const updateLeaveRecord = async (req, res) => {
  try {
    const requester = await getRequester(req);
    if (!requester || !["admin", "hr"].includes(requester.role)) {
      return res.status(403).json({ message: "Admin or HR access required." });
    }

    const record = await LeaveRecord.findByPk(Number(req.params.id), {
      include: [{ model: User, as: "employee", attributes: EMPLOYEE_ATTRIBUTES }]
    });
    if (!record || (requester.role === "hr" && String(record.campus).toLowerCase() !== String(requester.campus || "").toLowerCase())) {
      return res.status(404).json({ message: "Leave record not found." });
    }

    const { status, leaveType, startDate, endDate } = req.body || {};
    const nextStatus = status ?? record.status;
    const nextType = leaveType ?? record.leaveType;
    const nextStartDate = startDate ?? record.startDate;
    const nextEndDate = endDate ?? record.endDate;
    if (!LEAVE_STATUSES.includes(nextStatus) || !LEAVE_TYPES.includes(nextType)
      || !isValidDateOnly(nextStartDate) || !isValidDateOnly(nextEndDate) || nextEndDate < nextStartDate) {
      return res.status(400).json({ message: "Provide a valid leave type, status, and date range." });
    }

    const nextStartFraction = req.body?.startDayFraction === undefined ? Number(record.startDayFraction) : Math.min(1, Math.max(0.25, Number(req.body.startDayFraction)));
    const nextEndFraction = req.body?.endDayFraction === undefined ? Number(record.endDayFraction) : Math.min(1, Math.max(0.25, Number(req.body.endDayFraction)));
    const requestedPayType = req.body?.payType === undefined ? record.payType : (req.body.payType === "without_pay" ? "without_pay" : "with_pay");
    const nextPayType = ALWAYS_PAID.includes(nextType) ? "with_pay" : requestedPayType;
    // Re-check service credits when anything that uses them changes (not for
    // a note-only edit of an older leave).
    const creditFieldsChanged = nextStatus !== record.status || nextType !== record.leaveType || nextPayType !== record.payType
      || String(nextStartDate).slice(0, 10) !== String(record.startDate).slice(0, 10) || String(nextEndDate).slice(0, 10) !== String(record.endDate).slice(0, 10)
      || nextStartFraction !== Number(record.startDayFraction) || nextEndFraction !== Number(record.endDayFraction);
    if (record.employee && creditFieldsChanged && chargesServiceCredits({ leaveType: nextType, payType: nextPayType })) {
      const problem = await checkServiceCredits({
        employee: record.employee,
        leave: { id: record.id, leaveType: nextType, payType: nextPayType, startDate: nextStartDate, endDate: nextEndDate, startDayFraction: nextStartFraction, endDayFraction: nextEndFraction, status: nextStatus },
        excludeId: record.id
      });
      if (problem) return res.status(400).json({ message: problem });
    }
    if (nextType === "wellness" && record.employee) {
      const problem = await checkWellness({
        employee: record.employee,
        leave: { id: record.id, startDate: nextStartDate, endDate: nextEndDate, startDayFraction: nextStartFraction, endDayFraction: nextEndFraction, status: nextStatus },
        excludeId: record.id
      });
      if (problem) return res.status(400).json({ message: problem });
    }

    await record.update({
      status: nextStatus,
      leaveType: nextType,
      startDate: nextStartDate,
      endDate: nextEndDate,
      payType: nextPayType,
      startDayFraction: nextStartFraction,
      endDayFraction: nextEndFraction,
      reason: req.body?.reason === undefined ? record.reason : String(req.body.reason || "").trim() || null
    });
    return res.json({ message: "Leave record updated.", leave: serializeLeave(record) });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to update leave record." });
  }
};

export const deleteLeaveRecord = async (req, res) => {
  try {
    const requester = await getRequester(req);
    if (!requester || !["admin", "hr"].includes(requester.role)) {
      return res.status(403).json({ message: "Admin or HR access required." });
    }

    const record = await LeaveRecord.findByPk(Number(req.params.id));
    if (!record || (requester.role === "hr" && String(record.campus).toLowerCase() !== String(requester.campus || "").toLowerCase())) {
      return res.status(404).json({ message: "Leave record not found." });
    }
    await record.destroy();
    return res.json({ message: "Leave record deleted." });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to delete leave record." });
  }
};

/** GET /api/leaves/wellness?userId=&year= — an employee's wellness leave (admin/HR). */
export const getWellnessBalance = async (req, res) => {
  try {
    const requester = await getRequester(req);
    if (!requester || !["admin", "hr"].includes(requester.role)) {
      return res.status(403).json({ message: "Admin or HR access required." });
    }
    const employee = await User.findByPk(Number(req.query.userId), { attributes: EMPLOYEE_ATTRIBUTES });
    if (!canAccessEmployee(requester, employee)) {
      return res.status(404).json({ message: "Employee not found or unavailable." });
    }
    const year = yearOf(req.query.year);
    if (!year) return res.status(400).json({ message: "Enter a valid year." });
    res.set("Cache-Control", "no-store");
    return res.json({ rules: WELLNESS_RULES, wellness: await wellnessFor(employee, year) });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to load wellness leave." });
  }
};

/** GET /api/leaves/me?year= — the signed-in employee's own leave records and wellness leave. */
export const getMyLeaves = async (req, res) => {
  try {
    const employee = await User.findByPk(req.user?.id, { attributes: EMPLOYEE_ATTRIBUTES });
    if (!employee) return res.status(401).json({ message: "Unauthorized request." });
    const year = yearOf(req.query.year);
    if (!year) return res.status(400).json({ message: "Enter a valid year." });
    const records = await LeaveRecord.findAll({
      where: {
        userId: employee.id,
        startDate: { [Op.lte]: `${year}-12-31` },
        endDate: { [Op.gte]: `${year}-01-01` }
      },
      order: [["startDate", "DESC"], ["id", "DESC"]]
    });
    res.set("Cache-Control", "no-store");
    return res.json({
      year,
      asOf: todayInManila(),
      employee: { id: employee.id, name: employee.CompleteName, category: employee.employeeCategory || "regular" },
      rules: WELLNESS_RULES,
      wellness: await wellnessFor(employee, year),
      // Wellness leave reasons are confidential; the employee sees their own.
      leaves: records.map((record) => {
        const { employeeName: _name, employeeEmail: _email, department: _department, ...leave } = serializeLeave(record);
        return leave;
      })
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to load your leave." });
  }
};
