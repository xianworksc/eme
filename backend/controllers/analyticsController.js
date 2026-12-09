import { Op } from "sequelize";
import AttendanceRecord from "../models/AttendanceRecord.js";
import LeaveRecord from "../models/LeaveRecord.js";
import SalaryRecord from "../models/SalaryRecord.js";
import User from "../models/User.js";
import { getOfficialTimeConfig, resolveUserOfficialTime } from "../utils/officialTimeService.js";
import { addDays, computeDashboardAnalytics, normalizePeriod, toDateKey } from "../utils/dashboardAnalytics.js";

const localToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

// Users has `timestamps: false`, so there is no createdAt column to select.
export const ANALYTICS_USER_ATTRIBUTES = ["id", "CompleteName", "employeeBiometricId", "department", "campus", "employeeCategory", "salaryGrade", "officialTime", "isBanned"];

export const ANALYTICS_ATTENDANCE_ATTRIBUTES = ["matchedUserId", "employeeBiometricId", "attendanceDate", "timeIn", "timeOut", "amTimeIn", "amTimeOut", "noonTimeOut", "noonTimeIn", "pmTimeIn", "pmTimeOut", "eveningTimeIn", "eveningTimeOut", "remarks"];
export const ANALYTICS_LEAVE_ATTRIBUTES = ["id", "userId", "leaveType", "startDate", "endDate", "status", "payType", "startDayFraction", "endDayFraction"];
export const ANALYTICS_PAYROLL_ATTRIBUTES = ["payPeriodEnd", "employeeCategory", "grossSalary", "netSalary", "totalDeduction", "employerContribution", "gsisDeduction", "philhealthDeduction", "pagibigDeduction", "sssDeduction", "taxDeduction", "otherDeduction", "status"];

const departmentOf = (user) => String(user.campus || user.department || "").trim().toLowerCase() || "unassigned";

/**
 * GET /api/analytics/dashboard?days=30&department=hrmo
 *
 * Admin: every non-admin employee, plus payroll totals.
 * HR: employees of their own office only, without payroll figures.
 */
export const getDashboardAnalytics = async (req, res) => {
  try {
    const requester = await User.findByPk(req.user?.id, { attributes: ["id", "role", "campus"] });
    if (!requester) return res.status(401).json({ message: "Unauthorized request." });

    const role = String(requester.role || "").trim().toLowerCase();
    const isAdmin = role === "admin";
    const requesterCampus = String(requester.campus || "").trim().toLowerCase();
    const days = normalizePeriod(req.query.days);
    const departmentFilter = String(req.query.department || "").trim().toLowerCase();
    const today = localToday();

    const users = await User.findAll({
      where: { role: { [Op.ne]: "admin" } },
      attributes: ANALYTICS_USER_ATTRIBUTES
    });
    const scopedUsers = users
      .filter((user) => !user.isBanned)
      .filter((user) => isAdmin || departmentOf(user) === requesterCampus);
    const departments = [...new Set(scopedUsers.map(departmentOf))].sort();
    const selectedUsers = departmentFilter ? scopedUsers.filter((user) => departmentOf(user) === departmentFilter) : scopedUsers;

    const config = await getOfficialTimeConfig();
    const employees = selectedUsers.map((user) => ({
      id: Number(user.id),
      name: user.CompleteName,
      department: departmentOf(user),
      category: user.employeeCategory || null,
      biometricId: user.employeeBiometricId || null,
      salaryGrade: user.salaryGrade || null,
      schedule: resolveUserOfficialTime(user, config).schedule
    }));

    const userIds = employees.map((employee) => employee.id);
    const biometricIds = employees.map((employee) => String(employee.biometricId || "").trim()).filter(Boolean);
    const ownership = [];
    if (userIds.length) ownership.push({ matchedUserId: { [Op.in]: userIds } });
    if (biometricIds.length) ownership.push({ matchedUserId: null, employeeBiometricId: { [Op.in]: biometricIds } });

    let records = [];
    if (ownership.length) {
      // Anchor on the latest uploaded day, then load the current and previous period.
      const latest = await AttendanceRecord.max("attendanceDate", {
        where: { [Op.and]: [{ attendanceDate: { [Op.lte]: today } }, { [Op.or]: ownership }] }
      });
      const anchor = toDateKey(latest) || today;
      records = await AttendanceRecord.findAll({
        where: {
          [Op.and]: [
            { attendanceDate: { [Op.between]: [addDays(anchor, -(days * 2 - 1)), anchor] } },
            { [Op.or]: ownership }
          ]
        },
        attributes: ANALYTICS_ATTENDANCE_ATTRIBUTES,
        raw: true
      });
    }

    const leaves = userIds.length
      ? await LeaveRecord.findAll({
        where: {
          userId: { [Op.in]: userIds },
          [Op.or]: [
            { status: "pending" },
            { endDate: { [Op.gte]: addDays(today, -(days * 2 + 14)) } }
          ]
        },
        attributes: ANALYTICS_LEAVE_ATTRIBUTES,
        raw: true
      })
      : [];

    let payroll = null;
    if (isAdmin) {
      const anchor = new Date(`${today}T00:00:00Z`);
      const since = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() - 5, 1)).toISOString().slice(0, 10);
      const payrollWhere = { payPeriodEnd: { [Op.gte]: since } };
      if (departmentFilter) payrollWhere.campus = departmentFilter;
      payroll = await SalaryRecord.findAll({
        where: payrollWhere,
        attributes: ANALYTICS_PAYROLL_ATTRIBUTES,
        raw: true
      });
    }

    res.set("Cache-Control", "no-store");
    return res.json({
      scope: { role, department: departmentFilter || null, office: isAdmin ? null : requesterCampus },
      ...computeDashboardAnalytics({ employees, records, leaves, payroll, today, days, departments })
    });
  } catch (err) {
    return res.status(500).json({ message: "Failed to load dashboard analytics.", error: err.message });
  }
};
