import { Op } from "sequelize";
import User from "../models/User.js";
import LeaveRecord from "../models/LeaveRecord.js";
import CompensatoryCredit from "../models/CompensatoryCredit.js";
import { getOfficialTimeConfig, resolveUserOfficialTime } from "../utils/officialTimeService.js";
import { validateCtoRequest } from "../utils/serviceCredits.js";

// "cto" = compensatory time-off, paid from the employee's COC balance.
const LEAVE_TYPES = ["annual", "sick", "emergency", "maternity", "paternity", "other", "cto"];
const EMPLOYEE_ATTRIBUTES = ["id", "CompleteName", "email", "role", "campus", "department", "employeeCategory", "officialTime"];

/**
 * CTO rules (CSC-DBM JC No. 2, s. 2004): regular employees only, half or
 * whole days, at most 5 consecutive workdays, and enough COC earned before
 * the date. Returns an error message or "".
 */
const checkCto = async ({ employee, leave, excludeId }) => {
  const [entries, others, config] = await Promise.all([
    CompensatoryCredit.findAll({ where: { userId: employee.id } }),
    LeaveRecord.findAll({ where: { userId: employee.id, leaveType: "cto", status: { [Op.in]: ["approved", "pending"] } } }),
    getOfficialTimeConfig()
  ]);
  const schedule = resolveUserOfficialTime(employee, config).schedule;
  const errors = validateCtoRequest({
    leave,
    entries: entries.map((entry) => ({ id: entry.id, workDate: String(entry.workDate).slice(0, 10), dayType: entry.dayType, hoursRendered: Number(entry.hoursRendered) })),
    otherCtoLeaves: others.filter((other) => other.id !== excludeId).map((other) => ({
      id: other.id,
      startDate: String(other.startDate).slice(0, 10),
      endDate: String(other.endDate).slice(0, 10),
      startDayFraction: Number(other.startDayFraction ?? 1),
      endDayFraction: Number(other.endDayFraction ?? 1),
      status: other.status
    })),
    schedule,
    employeeCategory: employee.employeeCategory
  });
  return errors.join(" ");
};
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
    if (leaveType === "cto") {
      const problem = await checkCto({ employee, leave: { startDate, endDate, startDayFraction, endDayFraction, status } });
      if (problem) return res.status(400).json({ message: problem });
    }

    const record = await LeaveRecord.create({
      userId,
      campus: employee.campus || requester.campus || "",
      leaveType,
      startDate,
      endDate,
      status,
      // CTO is time-off with full pay.
      payType: leaveType !== "cto" && req.body?.payType === "without_pay" ? "without_pay" : "with_pay",
      startDayFraction,
      endDayFraction,
      reason: reason || null,
      recordedBy: requester.id
    });
    record.employee = employee;
    return res.status(201).json({ message: "Leave record added.", leave: serializeLeave(record) });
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
    if (nextType === "cto" && record.employee) {
      const problem = await checkCto({
        employee: record.employee,
        leave: { id: record.id, startDate: nextStartDate, endDate: nextEndDate, startDayFraction: nextStartFraction, endDayFraction: nextEndFraction, status: nextStatus },
        excludeId: record.id
      });
      if (problem) return res.status(400).json({ message: problem });
    }

    const nextPayType = req.body?.payType === undefined ? record.payType : (req.body.payType === "without_pay" ? "without_pay" : "with_pay");
    await record.update({
      status: nextStatus,
      leaveType: nextType,
      startDate: nextStartDate,
      endDate: nextEndDate,
      payType: nextType === "cto" ? "with_pay" : nextPayType,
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
