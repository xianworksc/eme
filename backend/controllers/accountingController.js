import { Op } from "sequelize";
import AccountingEntry from "../models/AccountingEntry.js";
import SalaryRecord from "../models/SalaryRecord.js";
import SalaryProfile from "../models/SalaryProfile.js";
import AttendanceRecord from "../models/AttendanceRecord.js";
import LeaveRecord from "../models/LeaveRecord.js";
import User from "../models/User.js";
import { calculatePayrollLeaveDays } from "../utils/payrollLeaveRules.js";
import { evaluateAttendanceRecord, isWorkDay, officialTimePayload, requiredMinutesPerDay } from "../utils/officialTime.js";
import { getOfficialTimeConfig, resolveUserOfficialTime } from "../utils/officialTimeService.js";
import { lookupMonthlySalary } from "../utils/salarySchedule.js";
import { computeGovernmentDeductions, normalizeDeductionOptions, payPeriodMonthFraction } from "../utils/governmentDeductions.js";
import { getDeductionSettings } from "../utils/deductionSettingsService.js";
import {
  SALARY_GRADE_CATEGORIES,
  applyAssignedSalary,
  buildSalaryBasis,
  describeAssignedSalary,
  getSalaryScheduleSettings,
  missingSalaryGradeMessage,
  resolveAssignedSalary
} from "../utils/salaryGradeService.js";

const VALID_CAMPUSES = [
  "tourism",
  "mayor's office",
  "hrmo",
  "sb",
  "vice mayor office",
  "mpdo",
  "mswdo",
  "meo",
  "mao",
  "budget",
  "malasakit",
  "gad",
  "bac",
  "treasurer",
  "accounting",
  "masso",
  "gso",
  "mcr"
];
const VALID_TYPES = ["income", "expense"];
const VALID_SALARY_STATUSES = ["pending", "paid"];
const VALID_EMPLOYEE_CATEGORIES = ["regular", "cos", "job_order"];

const normalizeCampusValue = (value) => {
  const normalized = String(value || "").trim().toLowerCase().replace(/\s+/g, " ");

  if (normalized === "mayors office") {
    return "mayor's office";
  }

  return normalized;
};

const parseNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const parseCount = (value) => {
  const parsed = Number(value);

  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return Math.max(0, Math.floor(parsed));
};

// Free-text grades are upper-cased ("sg-11" -> "SG-11"); the canonical
// "SG-11 Step 2" label produced by the salary schedule is kept as-is.
const normalizeSalaryGradeLabel = (value) => {
  const text = String(value ?? "").trim();
  return /^SG-\d{1,2} Step \d$/.test(text) ? text : text.toUpperCase();
};

const roundMoney = (value) => Number((Number(value || 0)).toFixed(2));

const buildMonthRange = (monthRaw, yearRaw) => {
  const month = Number(monthRaw);
  const year = Number(yearRaw);

  const hasValidMonth = Number.isInteger(month) && month >= 1 && month <= 12;
  const hasValidYear = Number.isInteger(year) && year >= 1900 && year <= 9999;

  if (!hasValidMonth || !hasValidYear) {
    return null;
  }

  const monthText = String(month).padStart(2, "0");
  const current = `${year}-${monthText}`;
  const nextMonthDate = new Date(Date.UTC(year, month, 1));
  const nextYear = nextMonthDate.getUTCFullYear();
  const nextMonth = String(nextMonthDate.getUTCMonth() + 1).padStart(2, "0");

  return {
    start: `${current}-01`,
    endExclusive: `${nextYear}-${nextMonth}-01`
  };
};

const getRequesterScope = async (requesterId) => {
  const requester = await User.findByPk(requesterId, {
    attributes: ["id", "role", "campus"]
  });

  if (!requester) {
    return { requester: null, role: "", campus: "" };
  }

  return {
    requester,
    role: String(requester.role || "").trim().toLowerCase(),
    campus: String(requester.campus || "").trim().toLowerCase()
  };
};

const buildCampusFilter = (scope, requestedCampus) => {

  const normalized = normalizeCampusValue(requestedCampus);

  if (!normalized) {
    return null;
  }

  return VALID_CAMPUSES.includes(normalized) ? normalized : "__invalid__";
};

const resolveCampusForWrite = (scope, bodyCampus) => {
  const campus = normalizeCampusValue(bodyCampus);

  if (!VALID_CAMPUSES.includes(campus)) {
    return null;
  }

  return campus;
};

const computeAttendanceCounts = async ({ employeeBiometricId, payPeriodStart, payPeriodEnd, officialTime }) => {
  if (!employeeBiometricId || !payPeriodStart || !payPeriodEnd) {
    return {
      workingDays: 0,
      presentDays: 0,
      absentDays: 0,
      holidayDays: 0,
      attendanceDates: [],
      attendanceRecordCount: 0
    };
  }

  const startDate = new Date(`${payPeriodStart}T00:00:00.000Z`);
  const endDate = new Date(`${payPeriodEnd}T00:00:00.000Z`);

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate < startDate) {
    return {
      workingDays: 0,
      presentDays: 0,
      absentDays: 0,
      holidayDays: 0,
      attendanceDates: [],
      attendanceRecordCount: 0
    };
  }

  const records = await AttendanceRecord.findAll({
    where: {
      employeeBiometricId,
      attendanceDate: {
        [Op.gte]: payPeriodStart,
        [Op.lte]: payPeriodEnd
      }
    },
    attributes: [
      "attendanceDate", "amTimeIn", "amTimeOut", "noonTimeOut", "noonTimeIn",
      "pmTimeIn", "pmTimeOut", "timeIn", "timeOut"
    ]
  });

  // Only punches on the employee's official workdays count toward payroll;
  // work on a rest day does not offset an absence on a workday.
  const workDayRecords = records.filter((record) => isWorkDay(officialTime, String(record.attendanceDate).slice(0, 10)));
  const presentDates = new Set(workDayRecords.map((record) => String(record.attendanceDate).slice(0, 10)));
  const presentDays = presentDates.size;

  let workingDays = 0;

  for (let cursor = new Date(startDate); cursor <= endDate; cursor = new Date(cursor.getTime() + 24 * 3600 * 1000)) {
    if (isWorkDay(officialTime, cursor)) {
      workingDays += 1;
    }
  }

  const absentDays = Math.max(0, workingDays - presentDays);

  // Tardiness/undertime against the official time, worst record per day.
  const undertimeByDate = new Map();
  let lateCount = 0;
  workDayRecords.forEach((record) => {
    const key = String(record.attendanceDate).slice(0, 10);
    const evaluation = evaluateAttendanceRecord(officialTime, record.toJSON ? record.toJSON() : record);
    if (evaluation.late && !undertimeByDate.has(key)) lateCount += 1;
    undertimeByDate.set(key, Math.max(undertimeByDate.get(key) || 0, evaluation.undertimeMinutes));
  });
  const undertimeMinutes = [...undertimeByDate.values()].reduce((sum, value) => sum + value, 0);

  return {
    workingDays,
    presentDays,
    absentDays,
    holidayDays: 0,
    lateDays: lateCount,
    undertimeMinutes,
    attendanceDates: [...presentDates],
    attendanceRecordCount: records.length
  };
};

const resolvePayrollAttendance = async ({ employeeBiometricId, payPeriodStart, payPeriodEnd }) => {
  const employee = employeeBiometricId
    ? await User.findOne({ where: { employeeBiometricId }, attributes: ["id", "campus", "officialTime"] })
    : null;
  const officialTimeConfig = await getOfficialTimeConfig();
  const officialTimeResolved = employee
    ? resolveUserOfficialTime(employee, officialTimeConfig)
    : { schedule: officialTimeConfig.default, source: "default" };
  const officialTime = officialTimeResolved.schedule;
  const attendance = await computeAttendanceCounts({ employeeBiometricId, payPeriodStart, payPeriodEnd, officialTime });
  const leaves = employee && payPeriodStart && payPeriodEnd
    ? await LeaveRecord.findAll({
      where: {
        userId: employee.id,
        startDate: { [Op.lte]: payPeriodEnd },
        endDate: { [Op.gte]: payPeriodStart },
        status: { [Op.in]: ["approved", "pending"] }
      },
      attributes: ["leaveType", "startDate", "endDate", "status", "payType", "startDayFraction", "endDayFraction"]
    })
    : [];
  const leavePayroll = calculatePayrollLeaveDays({
    payPeriodStart,
    payPeriodEnd,
    attendanceDates: attendance.attendanceDates,
    leaves,
    officialTime
  });
  // If no attendance upload exists for this employee and pay period, missing
  // dates cannot safely be distinguished from an unuploaded file. Keep them
  // unresolved for HR instead of automatically deducting the entire period.
  if (attendance.attendanceRecordCount === 0 && leavePayroll.workingDays > 0) {
    leavePayroll.absentDays = 0;
    leavePayroll.unresolvedAttendanceDays = Number(Math.max(
      0,
      leavePayroll.workingDays
        - leavePayroll.approvedPaidLeaveDays
        - leavePayroll.unpaidLeaveDays
        - leavePayroll.pendingLeaveDays
    ).toFixed(2));
  }
  const payrollData = {
    workingDays: attendance.workingDays,
    presentDays: attendance.presentDays,
    absentDays: Math.max(0, Math.ceil(leavePayroll.unpaidLeaveDays + leavePayroll.absentDays)),
    inferredAbsentDays: leavePayroll.absentDays,
    holidayDays: attendance.holidayDays,
    approvedPaidLeaveDays: leavePayroll.approvedPaidLeaveDays,
    unpaidLeaveDays: leavePayroll.unpaidLeaveDays,
    pendingLeaveDays: leavePayroll.pendingLeaveDays,
    unresolvedAttendanceDays: leavePayroll.unresolvedAttendanceDays,
    payablePresentDays: leavePayroll.payablePresentDays,
    lateDays: attendance.lateDays,
    undertimeMinutes: attendance.undertimeMinutes,
    // A workday of the official time expressed in standard 8-hour days, e.g.
    // 1.25 for a 10-hour compressed-work-week day.
    dayEquivalent: Number((requiredMinutesPerDay(officialTime) / 480).toFixed(4)) || 1,
    officialTime: officialTimePayload(officialTimeResolved),
    payrollLeaveApplied: true
  };
  return {
    employeeLinked: Boolean(employee),
    attendance: { ...attendance, ...payrollData },
    leavePayroll: {
      ...leavePayroll,
      officialTime: payrollData.officialTime,
      lateDays: payrollData.lateDays,
      undertimeMinutes: payrollData.undertimeMinutes,
      employeeLinked: Boolean(employee),
      leaveEntries: leaves.map((leave) => ({
        leaveType: leave.leaveType,
        startDate: String(leave.startDate).slice(0, 10),
        endDate: String(leave.endDate).slice(0, 10),
        status: leave.status,
        payType: leave.payType,
        startDayFraction: Number(leave.startDayFraction ?? 1),
        endDayFraction: Number(leave.endDayFraction ?? 1)
      }))
    },
    payrollData
  };
};

const payrollFinalizationIssue = (resolution) => {
  if (!resolution?.employeeLinked) return "Employee biometric ID is not linked to an employee account, so Leave Tracking cannot be checked.";
  if (resolution.leavePayroll.pendingLeaveDays > 0) return `HR verification required: ${resolution.leavePayroll.pendingLeaveDays} pending leave day(s) overlap this pay period.`;
  if (resolution.leavePayroll.unresolvedAttendanceDays > 0) return `HR verification required: ${resolution.leavePayroll.unresolvedAttendanceDays} workday(s) have no attendance or approved leave.`;
  return "";
};

/**
 * Replaces the salary grade/amount in a payroll payload with the Salary Grade
 * and Step that HR/admin assigned to the employee, priced from the schedule in
 * effect at the start of the pay period.
 */
const withAssignedSalary = async (payload, date) => {
  const assigned = await resolveAssignedSalary({
    employeeBiometricId: payload?.employeeBiometricId,
    date: date || payload?.payPeriodStart
  });
  const { payload: nextPayload, applied } = applyAssignedSalary(payload, assigned);
  return { payload: nextPayload, salaryGradeInfo: describeAssignedSalary(assigned, applied) };
};

/**
 * Regular/COS pay is priced from the employee's Salary Grade. When the grade
 * is missing and no manual amount was given, say so instead of the generic
 * "salary grade amount greater than 0" validation message.
 */
const explainSalaryError = (error, payload, salaryGradeInfo) => {
  const category = String(payload?.employeeCategory || "regular").trim().toLowerCase();
  const amount = Number(payload?.salaryGradeAmount || 0);
  if (SALARY_GRADE_CATEGORIES.includes(category) && !salaryGradeInfo && !(amount > 0)) {
    return missingSalaryGradeMessage(payload?.employeeName, category);
  }
  return error;
};

const computeSalaryBreakdown = (payload, fallback = {}, deductionSettings = null) => {
  const employeeCategory = String(payload?.employeeCategory ?? fallback.employeeCategory ?? "regular").trim().toLowerCase();
  const salaryGrade = normalizeSalaryGradeLabel(payload?.salaryGrade ?? fallback.salaryGrade);
  const salaryGradeAmount = Math.max(0, parseNumber(payload?.salaryGradeAmount ?? fallback.salaryGradeAmount) || 0);
  const workingDays = parseCount(payload?.workingDays ?? fallback.workingDays);
  const presentDays = parseCount(payload?.presentDays ?? fallback.presentDays);
  const absentDays = parseCount(payload?.absentDays ?? fallback.absentDays);
  const inferredAbsentDays = Math.max(0, Number(payload?.inferredAbsentDays ?? fallback.inferredAbsentDays ?? 0) || 0);
  const holidayDays = parseCount(payload?.holidayDays ?? fallback.holidayDays);
  const payrollLeaveApplied = Boolean(payload?.payrollLeaveApplied ?? fallback.payrollLeaveApplied ?? false);
  const approvedPaidLeaveDays = Math.max(0, Number(payload?.approvedPaidLeaveDays ?? fallback.approvedPaidLeaveDays ?? 0) || 0);
  const unpaidLeaveDays = Math.max(0, Number(payload?.unpaidLeaveDays ?? fallback.unpaidLeaveDays ?? 0) || 0);
  const pendingLeaveDays = Math.max(0, Number(payload?.pendingLeaveDays ?? fallback.pendingLeaveDays ?? 0) || 0);
  const unresolvedAttendanceDays = Math.max(0, Number(payload?.unresolvedAttendanceDays ?? fallback.unresolvedAttendanceDays ?? 0) || 0);
  const payablePresentDays = Math.max(0, Number(payload?.payablePresentDays ?? fallback.payablePresentDays ?? presentDays) || 0);
  const dailyRate = Math.max(0, parseNumber(payload?.dailyRate ?? fallback.dailyRate) || 0);
  const rawDayEquivalent = Number(payload?.dayEquivalent ?? fallback.dayEquivalent ?? 1);
  const dayEquivalent = Number.isFinite(rawDayEquivalent) && rawDayEquivalent > 0 ? Math.min(2, rawDayEquivalent) : 1;
  const allowance = Math.max(0, parseNumber(payload?.allowance ?? fallback.allowance) || 0);
  const overtimeHours = Math.max(0, parseNumber(payload?.overtimeHours ?? fallback.overtimeHours) || 0);
  const overtimeRate = Math.max(0, parseNumber(payload?.overtimeRate ?? fallback.overtimeRate) || 0);
  const autoGovernmentDeductions = payload?.autoGovernmentDeductions !== undefined
    ? Boolean(payload.autoGovernmentDeductions)
    : fallback.autoGovernmentDeductions !== undefined
      ? Boolean(fallback.autoGovernmentDeductions)
      : true;

  let taxDeduction = Math.max(0, parseNumber(payload?.taxDeduction ?? fallback.taxDeduction) || 0);
  let sssDeduction = Math.max(0, parseNumber(payload?.sssDeduction ?? fallback.sssDeduction) || 0);
  let gsisDeduction = Math.max(0, parseNumber(payload?.gsisDeduction ?? fallback.gsisDeduction) || 0);
  let philhealthDeduction = Math.max(0, parseNumber(payload?.philhealthDeduction ?? fallback.philhealthDeduction) || 0);
  let pagibigDeduction = Math.max(0, parseNumber(payload?.pagibigDeduction ?? fallback.pagibigDeduction) || 0);
  const otherDeduction = Math.max(0, parseNumber(payload?.otherDeduction ?? fallback.otherDeduction) || 0);

  if (!VALID_EMPLOYEE_CATEGORIES.includes(employeeCategory)) {
    return { error: "Employee category must be regular, cos, or job_order." };
  }

  let basicSalary = 0;

  if (employeeCategory === "regular") {
    if (salaryGradeAmount <= 0) {
      return { error: "Regular employee requires salary grade amount greater than 0." };
    }

    // Monthly ÷ 22 is the value of a standard 8-hour day; a longer
    // compressed-work-week day is worth proportionally more.
    const unpaidLeaveDeduction = payrollLeaveApplied
      ? (salaryGradeAmount / 22) * dayEquivalent * (unpaidLeaveDays + inferredAbsentDays)
      : 0;
    basicSalary = Number(Math.max(0, salaryGradeAmount - unpaidLeaveDeduction).toFixed(2));
  }

  if (employeeCategory === "cos") {
    if (salaryGradeAmount <= 0) {
      return { error: "COS employee requires salary grade amount greater than 0." };
    }

    if (workingDays <= 0) {
      return { error: "COS employee requires working days greater than 0." };
    }

    const payableDays = payrollLeaveApplied
      ? Math.max(0, workingDays - unpaidLeaveDays - inferredAbsentDays - holidayDays)
      : Math.max(0, workingDays - absentDays - holidayDays);
    basicSalary = Number(((salaryGradeAmount / workingDays) * payableDays).toFixed(2));
  }

  if (employeeCategory === "job_order") {
    if (dailyRate <= 0) {
      return { error: "Job order employee requires daily rate greater than 0." };
    }

    // The daily rate covers an 8-hour day; longer official days pay pro rata.
    basicSalary = Number((dailyRate * dayEquivalent * (payrollLeaveApplied ? payablePresentDays : presentDays)).toFixed(2));
  }

  const overtimePay = Number((overtimeHours * overtimeRate).toFixed(2));
  const grossSalary = Number((basicSalary + allowance).toFixed(2));

  const deductionOptions = normalizeDeductionOptions(
    payload?.deductionOptions ?? fallback.deductionOptions,
    employeeCategory,
    deductionSettings
  );
  let deductionBreakdown = null;
  let employerContribution = 0;

  if (autoGovernmentDeductions) {
    const monthlyRate = employeeCategory === "job_order" ? dailyRate * 22 : salaryGradeAmount;
    deductionBreakdown = computeGovernmentDeductions({
      employeeCategory,
      monthlyRate,
      basicEarned: basicSalary,
      allowance,
      options: deductionOptions,
      // Regular and COS pay is a monthly amount; JO pay covers only the
      // days in the pay period, so monthly contributions are prorated.
      settings: deductionSettings,
      periodFraction: employeeCategory === "job_order" && (deductionSettings?.prorateJobOrder ?? true)
        ? payPeriodMonthFraction(
          payload?.payPeriodStart ?? fallback.payPeriodStart,
          payload?.payPeriodEnd ?? fallback.payPeriodEnd
        )
        : 1
    });
    gsisDeduction = deductionBreakdown.gsis.employee;
    sssDeduction = deductionBreakdown.sss.employee;
    philhealthDeduction = deductionBreakdown.philhealth.employee;
    pagibigDeduction = deductionBreakdown.pagibig.employee;
    taxDeduction = deductionBreakdown.tax.total;
    employerContribution = deductionBreakdown.employerTotal;
  }

  const totalDeduction = Number((taxDeduction + sssDeduction + gsisDeduction + philhealthDeduction + pagibigDeduction + otherDeduction).toFixed(2));
  const netSalary = Number((grossSalary + overtimePay - totalDeduction).toFixed(2));

  return {
    computation: {
      employeeCategory,
      salaryGrade: salaryGrade || null,
      salaryGradeAmount: Number(salaryGradeAmount.toFixed(2)),
      workingDays,
      presentDays,
      absentDays,
      holidayDays,
      approvedPaidLeaveDays: Number(approvedPaidLeaveDays.toFixed(2)),
      unpaidLeaveDays: Number(unpaidLeaveDays.toFixed(2)),
      pendingLeaveDays: Number(pendingLeaveDays.toFixed(2)),
      unresolvedAttendanceDays: Number(unresolvedAttendanceDays.toFixed(2)),
      inferredAbsentDays: Number(inferredAbsentDays.toFixed(2)),
      absenceDeduction: Number((employeeCategory === "regular" && payrollLeaveApplied ? (salaryGradeAmount / 22) * dayEquivalent * (unpaidLeaveDays + inferredAbsentDays) : employeeCategory === "cos" && payrollLeaveApplied ? (salaryGradeAmount / Math.max(workingDays, 1)) * (unpaidLeaveDays + inferredAbsentDays) : employeeCategory === "job_order" && payrollLeaveApplied ? dailyRate * dayEquivalent * (unpaidLeaveDays + inferredAbsentDays) : 0).toFixed(2)),
      dayEquivalent,
      dailyRate: Number(dailyRate.toFixed(2)),
    autoGovernmentDeductions,
    basicSalary: Number(basicSalary.toFixed(2)),
    allowance: Number(allowance.toFixed(2)),
    overtimeHours: Number(overtimeHours.toFixed(2)),
    overtimeRate: Number(overtimeRate.toFixed(2)),
    overtimePay,
    taxDeduction: Number(taxDeduction.toFixed(2)),
    sssDeduction: Number(sssDeduction.toFixed(2)),
    gsisDeduction: Number(gsisDeduction.toFixed(2)),
    philhealthDeduction: Number(philhealthDeduction.toFixed(2)),
    pagibigDeduction: Number(pagibigDeduction.toFixed(2)),
    otherDeduction: Number(otherDeduction.toFixed(2)),
    deductionOptions,
    deductionBreakdown,
    employerContribution: Number(employerContribution.toFixed(2)),
    grossSalary,
    totalDeduction,
    netSalary
    }
  };
};

export const getAccountingEntries = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const campusFilter = buildCampusFilter(scope, req.query.campus ?? req.query.department);

    if (campusFilter === "__invalid__") {
      return res.status(400).json({ message: "Invalid office filter." });
    }

    const monthRange = req.query.month && req.query.year
      ? buildMonthRange(req.query.month, req.query.year)
      : null;

    if ((req.query.month || req.query.year) && !monthRange) {
      return res.status(400).json({ message: "Invalid month/year filter." });
    }

    const where = {};

    if (campusFilter) {
      where.campus = campusFilter;
    }

    if (monthRange) {
      where.entryDate = {
        [Op.gte]: monthRange.start,
        [Op.lt]: monthRange.endExclusive
      };
    }

    const typeFilter = String(req.query.type || "").trim().toLowerCase();

    if (typeFilter) {
      if (!VALID_TYPES.includes(typeFilter)) {
        return res.status(400).json({ message: "Invalid type filter." });
      }

      where.type = typeFilter;
    }

    const searchFilter = String(req.query.search || "").trim();

    if (searchFilter) {
      where[Op.or] = [
        {
          category: {
            [Op.like]: `%${searchFilter}%`
          }
        },
        {
          description: {
            [Op.like]: `%${searchFilter}%`
          }
        }
      ];
    }

    const entries = await AccountingEntry.findAll({
      where,
      order: [["entryDate", "DESC"], ["id", "DESC"]]
    });

    res.json({ entries });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const createAccountingEntry = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const type = String(req.body?.type || "").trim().toLowerCase();
    const category = String(req.body?.category || "").trim();
    const description = String(req.body?.description || "").trim();
    const amount = parseNumber(req.body?.amount);
    const entryDate = String(req.body?.entryDate || "").trim();

    if (!VALID_TYPES.includes(type)) {
      return res.status(400).json({ message: "Entry type must be income or expense." });
    }

    if (!category) {
      return res.status(400).json({ message: "Category is required." });
    }

    if (!amount || amount <= 0) {
      return res.status(400).json({ message: "Amount must be greater than 0." });
    }

    if (!entryDate.match(/^\d{4}-\d{2}-\d{2}$/)) {
      return res.status(400).json({ message: "Entry date must be YYYY-MM-DD." });
    }

    const campus = normalizeCampusValue(req.body?.campus ?? req.body?.department ?? "");

    if (!VALID_CAMPUSES.includes(campus)) {
      return res.status(400).json({ message: "Office is required and must be valid." });
    }

    const created = await AccountingEntry.create({
      type,
      category,
      description: description || null,
      amount,
      entryDate,
      campus,
      createdBy: req.user.id
    });

    res.status(201).json({ entry: created });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const updateAccountingEntry = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const entry = await AccountingEntry.findByPk(req.params.id);

    if (!entry) {
      return res.status(404).json({ message: "Accounting entry not found." });
    }

    const type = String(req.body?.type || entry.type).trim().toLowerCase();
    const category = String(req.body?.category || entry.category).trim();
    const description = String(req.body?.description ?? entry.description ?? "").trim();
    const amount = parseNumber(req.body?.amount ?? entry.amount);
    const entryDate = String(req.body?.entryDate || entry.entryDate).trim();

    if (!VALID_TYPES.includes(type)) {
      return res.status(400).json({ message: "Entry type must be income or expense." });
    }

    if (!category) {
      return res.status(400).json({ message: "Category is required." });
    }

    if (!amount || amount <= 0) {
      return res.status(400).json({ message: "Amount must be greater than 0." });
    }

    if (!entryDate.match(/^\d{4}-\d{2}-\d{2}$/)) {
      return res.status(400).json({ message: "Entry date must be YYYY-MM-DD." });
    }

    const campus = normalizeCampusValue(req.body?.campus ?? req.body?.department ?? entry.campus);

    if (!VALID_CAMPUSES.includes(campus)) {
      return res.status(400).json({ message: "Office must be a valid option." });
    }

    entry.type = type;
    entry.category = category;
    entry.description = description || null;
    entry.amount = amount;
    entry.entryDate = entryDate;
    entry.campus = campus;
    await entry.save();

    res.json({ entry });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const deleteAccountingEntry = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const entry = await AccountingEntry.findByPk(req.params.id);

    if (!entry) {
      return res.status(404).json({ message: "Accounting entry not found." });
    }

    await entry.destroy();
    res.json({ message: "Entry deleted." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const getAccountingSummary = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const monthRange = buildMonthRange(req.query.month, req.query.year);

    if (!monthRange) {
      return res.status(400).json({ message: "Valid month and year are required for summary." });
    }

    const campusFilter = buildCampusFilter(scope, req.query.campus ?? req.query.department);

    if (campusFilter === "__invalid__") {
      return res.status(400).json({ message: "Invalid office filter." });
    }

    const where = {
      entryDate: {
        [Op.gte]: monthRange.start,
        [Op.lt]: monthRange.endExclusive
      }
    };

    if (campusFilter) {
      where.campus = campusFilter;
    }

    const entries = await AccountingEntry.findAll({ where });

    const totals = entries.reduce(
      (accumulator, entry) => {
        const amount = parseNumber(entry.amount) || 0;

        if (entry.type === "income") {
          accumulator.income += amount;
        } else {
          accumulator.expense += amount;
        }

        return accumulator;
      },
      { income: 0, expense: 0 }
    );

    const income = Number(totals.income.toFixed(2));
    const expense = Number(totals.expense.toFixed(2));
    const balance = Number((income - expense).toFixed(2));

    res.json({
      month: Number(req.query.month),
      year: Number(req.query.year),
      campus: campusFilter || "all",
      income,
      expense,
      balance,
      entryCount: entries.length
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const previewSalaryComputation = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const payload = req.body || {};
    let payrollResolution = null;
    if (payload.employeeBiometricId && payload.payPeriodStart && payload.payPeriodEnd) {
      payrollResolution = await resolvePayrollAttendance({
        employeeBiometricId: String(payload.employeeBiometricId).trim(),
        payPeriodStart: payload.payPeriodStart,
        payPeriodEnd: payload.payPeriodEnd
      });
    }
    const { payload: pricedPayload, salaryGradeInfo } = await withAssignedSalary({
      ...payload,
      ...(payrollResolution?.payrollData || {})
    });
    const result = computeSalaryBreakdown(pricedPayload, {}, (await getDeductionSettings()).settings);

    if (result.error) {
      return res.status(400).json({ message: explainSalaryError(result.error, pricedPayload, salaryGradeInfo), salaryGradeInfo });
    }

    const computation = result.computation;

    res.json({
      computation,
      salaryGradeInfo,
      attendance: payrollResolution?.attendance || null,
      leavePayroll: payrollResolution?.leavePayroll || null
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * GET /api/accounting/salary-basis?employeeBiometricId=…&date=YYYY-MM-DD
 * The employee's pay basis from their assigned Salary Grade + Step, priced
 * from the salary schedule in effect on `date` (the pay period start).
 */
export const getSalaryBasis = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const employeeBiometricId = String(req.query.employeeBiometricId || "").trim();
    if (!employeeBiometricId) {
      return res.status(400).json({ message: "Employee biometric ID is required." });
    }

    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || "")) ? req.query.date : undefined;
    const category = VALID_EMPLOYEE_CATEGORIES.includes(String(req.query.category || "").toLowerCase())
      ? String(req.query.category).toLowerCase()
      : undefined;

    const employee = await User.findOne({
      where: { employeeBiometricId },
      attributes: ["id", "CompleteName", "employeeBiometricId", "campus", "position", "employeeCategory", "salaryGrade", "salaryStep"]
    });
    const settings = await getSalaryScheduleSettings();
    const assigned = employee?.salaryGrade && employee?.salaryStep
      ? lookupMonthlySalary({ grade: employee.salaryGrade, step: employee.salaryStep, date, settings })
      : null;
    const hasProfile = Boolean(await SalaryProfile.count({ where: { employeeBiometricId } }));

    res.json({
      ...buildSalaryBasis({ employee, assigned, category }),
      date: date || null,
      hasProfile
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const getSalaryProfiles = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const campusFilter = buildCampusFilter(scope, req.query.campus ?? req.query.department);

    if (campusFilter === "__invalid__") {
      return res.status(400).json({ message: "Invalid office filter." });
    }

    const where = {};

    if (campusFilter) {
      where.campus = campusFilter;
    }

    const profiles = await SalaryProfile.findAll({
      where,
      order: [["employeeName", "ASC"], ["id", "DESC"]]
    });

    const employeeWhere = {
      employeeBiometricId: { [Op.ne]: null },
      role: { [Op.ne]: "admin" }
    };
    if (campusFilter) employeeWhere.campus = campusFilter;
    const userRows = await User.findAll({
      where: employeeWhere,
      attributes: ["id", "CompleteName", "employeeBiometricId", "campus", "department", "employeeCategory", "salaryGrade", "salaryStep"],
      order: [["CompleteName", "ASC"]]
    });
    const salarySettings = await getSalaryScheduleSettings();
    const employees = userRows
      .filter((user) => String(user.employeeBiometricId || "").trim())
      .map((user) => ({
        id: user.id,
        employeeName: user.CompleteName,
        employeeBiometricId: String(user.employeeBiometricId).trim(),
        campus: user.campus,
        department: user.department,
        employeeCategory: user.employeeCategory,
        assignedSalary: user.salaryGrade && user.salaryStep
          ? lookupMonthlySalary({ grade: user.salaryGrade, step: user.salaryStep, settings: salarySettings })
          : null
      }));

    res.json({ profiles, employees, salarySettings });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const createSalaryProfile = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const employeeBiometricId = String(req.body?.employeeBiometricId || "").trim();
    const employeeName = String(req.body?.employeeName || "").trim();
    const employeeCategory = String(req.body?.employeeCategory || "").trim().toLowerCase();
    const employeeBiometricIdForGrade = String(req.body?.employeeBiometricId || "").trim();
    const { payload: gradedBody } = await withAssignedSalary(
      { ...(req.body || {}), employeeBiometricId: employeeBiometricIdForGrade, employeeCategory },
      new Date()
    );
    const salaryGrade = normalizeSalaryGradeLabel(gradedBody?.salaryGrade);
    const salaryGradeAmount = Math.max(0, parseNumber(gradedBody?.salaryGradeAmount) || 0);
    const dailyRate = Math.max(0, parseNumber(req.body?.dailyRate) || 0);
    const defaultAllowance = Math.max(0, parseNumber(req.body?.defaultAllowance) || 0);
    const defaultTaxDeduction = Math.max(0, parseNumber(req.body?.defaultTaxDeduction) || 0);
    const defaultSssDeduction = Math.max(0, parseNumber(req.body?.defaultSssDeduction) || 0);
    const defaultGsisDeduction = Math.max(0, parseNumber(req.body?.defaultGsisDeduction) || 0);
    const defaultPhilhealthDeduction = Math.max(0, parseNumber(req.body?.defaultPhilhealthDeduction) || 0);
    const defaultPagibigDeduction = Math.max(0, parseNumber(req.body?.defaultPagibigDeduction) || 0);
    const defaultOtherDeduction = Math.max(0, parseNumber(req.body?.defaultOtherDeduction) || 0);
    const autoGovernmentDeductions = req.body?.autoGovernmentDeductions !== undefined
      ? Boolean(req.body.autoGovernmentDeductions)
      : true;

    if (!employeeBiometricId) {
      return res.status(400).json({ message: "Employee biometric ID is required." });
    }

    if (!employeeName) {
      return res.status(400).json({ message: "Employee name is required." });
    }

    if (!VALID_EMPLOYEE_CATEGORIES.includes(employeeCategory)) {
      return res.status(400).json({ message: "Employee category must be regular, cos, or job_order." });
    }

    if (["regular", "cos"].includes(employeeCategory) && salaryGradeAmount <= 0) {
      return res.status(400).json({ message: "Salary grade amount must be greater than 0 for regular/COS." });
    }

    if (employeeCategory === "job_order" && dailyRate <= 0) {
      return res.status(400).json({ message: "Daily rate must be greater than 0 for job order." });
    }

    const campus = resolveCampusForWrite(scope, req.body?.campus ?? req.body?.department);

    if (!campus) {
      return res.status(400).json({ message: "Office is required and must be valid." });
    }

    const existing = await SalaryProfile.findOne({ where: { employeeBiometricId } });

    if (existing) {
      return res.status(400).json({ message: "Salary profile already exists for this biometric ID." });
    }

    const profile = await SalaryProfile.create({
      employeeBiometricId,
      employeeName,
      employeeCategory,
      salaryGrade: salaryGrade || null,
      salaryGradeAmount,
      dailyRate,
      defaultAllowance,
      defaultTaxDeduction,
      defaultSssDeduction,
      defaultGsisDeduction,
      defaultPhilhealthDeduction,
      defaultPagibigDeduction,
      defaultOtherDeduction,
      autoGovernmentDeductions,
      deductionOptions: normalizeDeductionOptions(req.body?.deductionOptions, employeeCategory, (await getDeductionSettings()).settings),
      campus,
      createdBy: req.user.id
    });

    res.status(201).json({ profile });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const updateSalaryProfile = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const profile = await SalaryProfile.findByPk(req.params.id);

    if (!profile) {
      return res.status(404).json({ message: "Salary profile not found." });
    }

    const employeeName = String(req.body?.employeeName || profile.employeeName).trim();
    const employeeCategory = String(req.body?.employeeCategory || profile.employeeCategory).trim().toLowerCase();
    const { payload: gradedBody } = await withAssignedSalary({
      salaryGrade: req.body?.salaryGrade ?? profile.salaryGrade,
      salaryGradeAmount: req.body?.salaryGradeAmount ?? profile.salaryGradeAmount,
      employeeBiometricId: profile.employeeBiometricId,
      employeeCategory
    }, new Date());
    const salaryGrade = normalizeSalaryGradeLabel(gradedBody.salaryGrade);
    const salaryGradeAmount = Math.max(0, parseNumber(gradedBody.salaryGradeAmount) || 0);
    const dailyRate = Math.max(0, parseNumber(req.body?.dailyRate ?? profile.dailyRate) || 0);
    const defaultAllowance = Math.max(0, parseNumber(req.body?.defaultAllowance ?? profile.defaultAllowance) || 0);
    const defaultTaxDeduction = Math.max(0, parseNumber(req.body?.defaultTaxDeduction ?? profile.defaultTaxDeduction) || 0);
    const defaultSssDeduction = Math.max(0, parseNumber(req.body?.defaultSssDeduction ?? profile.defaultSssDeduction) || 0);
    const defaultGsisDeduction = Math.max(0, parseNumber(req.body?.defaultGsisDeduction ?? profile.defaultGsisDeduction) || 0);
    const defaultPhilhealthDeduction = Math.max(0, parseNumber(req.body?.defaultPhilhealthDeduction ?? profile.defaultPhilhealthDeduction) || 0);
    const defaultPagibigDeduction = Math.max(0, parseNumber(req.body?.defaultPagibigDeduction ?? profile.defaultPagibigDeduction) || 0);
    const defaultOtherDeduction = Math.max(0, parseNumber(req.body?.defaultOtherDeduction ?? profile.defaultOtherDeduction) || 0);
    const autoGovernmentDeductions = req.body?.autoGovernmentDeductions !== undefined
      ? Boolean(req.body.autoGovernmentDeductions)
      : Boolean(profile.autoGovernmentDeductions);

    if (!employeeName) {
      return res.status(400).json({ message: "Employee name is required." });
    }

    if (!VALID_EMPLOYEE_CATEGORIES.includes(employeeCategory)) {
      return res.status(400).json({ message: "Employee category must be regular, cos, or job_order." });
    }

    if (["regular", "cos"].includes(employeeCategory) && salaryGradeAmount <= 0) {
      return res.status(400).json({ message: "Salary grade amount must be greater than 0 for regular/COS." });
    }

    if (employeeCategory === "job_order" && dailyRate <= 0) {
      return res.status(400).json({ message: "Daily rate must be greater than 0 for job order." });
    }

    const campus = resolveCampusForWrite(scope, req.body?.campus ?? req.body?.department ?? profile.campus);

    if (!campus) {
      return res.status(400).json({ message: "Office must be a valid option." });
    }

    profile.employeeName = employeeName;
    profile.employeeCategory = employeeCategory;
    profile.salaryGrade = salaryGrade || null;
    profile.salaryGradeAmount = salaryGradeAmount;
    profile.dailyRate = dailyRate;
    profile.defaultAllowance = defaultAllowance;
    profile.defaultTaxDeduction = defaultTaxDeduction;
    profile.defaultSssDeduction = defaultSssDeduction;
    profile.defaultGsisDeduction = defaultGsisDeduction;
    profile.defaultPhilhealthDeduction = defaultPhilhealthDeduction;
    profile.defaultPagibigDeduction = defaultPagibigDeduction;
    profile.defaultOtherDeduction = defaultOtherDeduction;
    profile.autoGovernmentDeductions = autoGovernmentDeductions;
    profile.deductionOptions = normalizeDeductionOptions(req.body?.deductionOptions ?? profile.deductionOptions, employeeCategory, (await getDeductionSettings()).settings);
    profile.campus = campus;
    await profile.save();

    res.json({ profile });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const deleteSalaryProfile = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const profile = await SalaryProfile.findByPk(req.params.id);

    if (!profile) {
      return res.status(404).json({ message: "Salary profile not found." });
    }

    await profile.destroy();
    res.json({ message: "Salary profile deleted." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const autofillSalaryFromAttendance = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const employeeBiometricId = String(req.body?.employeeBiometricId || "").trim();
    const payPeriodStart = String(req.body?.payPeriodStart || "").trim();
    const payPeriodEnd = String(req.body?.payPeriodEnd || "").trim();

    if (!employeeBiometricId) {
      return res.status(400).json({ message: "Employee biometric ID is required." });
    }

    if (!payPeriodStart.match(/^\d{4}-\d{2}-\d{2}$/) || !payPeriodEnd.match(/^\d{4}-\d{2}-\d{2}$/)) {
      return res.status(400).json({ message: "Pay period dates must be YYYY-MM-DD." });
    }

    const [profile, employee] = await Promise.all([
      SalaryProfile.findOne({ where: { employeeBiometricId } }),
      User.findOne({
        where: { employeeBiometricId },
        attributes: ["id", "CompleteName", "employeeBiometricId", "campus", "employeeCategory", "salaryGrade", "salaryStep"]
      })
    ]);

    if (!profile && !employee) {
      return res.status(404).json({ message: "No employee account or salary profile uses this biometric ID." });
    }

    const payrollResolution = await resolvePayrollAttendance({
      employeeBiometricId,
      payPeriodStart,
      payPeriodEnd
    });
    const attendanceCounts = payrollResolution.attendance;
    const { settings: deductionSettings } = await getDeductionSettings();

    // A salary profile carries allowance/deduction defaults; without one the
    // employee account (category, office, Salary Grade + Step) is enough —
    // regular/COS pay is priced from the assigned SG below.
    const employeeCategory = String(profile?.employeeCategory || employee?.employeeCategory || "regular").trim().toLowerCase();
    const baseSuggestion = {
      employeeName: profile?.employeeName || employee?.CompleteName || "",
      employeeBiometricId,
      employeeCategory: VALID_EMPLOYEE_CATEGORIES.includes(employeeCategory) ? employeeCategory : "regular",
      salaryGrade: profile?.salaryGrade || null,
      salaryGradeAmount: Number(profile?.salaryGradeAmount || 0),
      dailyRate: Number(profile?.dailyRate || 0),
      allowance: Number(profile?.defaultAllowance || 0),
      taxDeduction: Number(profile?.defaultTaxDeduction || 0),
      sssDeduction: Number(profile?.defaultSssDeduction || 0),
      gsisDeduction: Number(profile?.defaultGsisDeduction || 0),
      philhealthDeduction: Number(profile?.defaultPhilhealthDeduction || 0),
      pagibigDeduction: Number(profile?.defaultPagibigDeduction || 0),
      otherDeduction: Number(profile?.defaultOtherDeduction || 0),
      autoGovernmentDeductions: profile ? Boolean(profile.autoGovernmentDeductions) : true,
      deductionOptions: normalizeDeductionOptions(profile?.deductionOptions, employeeCategory, deductionSettings),
      campus: profile?.campus || normalizeCampusValue(employee?.campus) || null,
      payPeriodStart,
      payPeriodEnd,
      ...payrollResolution.payrollData
    };
    const { payload: suggested, salaryGradeInfo } = await withAssignedSalary(baseSuggestion, payPeriodStart);

    const result = computeSalaryBreakdown(suggested, {}, deductionSettings);

    if (result.error) {
      // Still return the suggestion so the form can show the employee and
      // the attendance counts next to the explanation.
      return res.status(400).json({ message: explainSalaryError(result.error, suggested, salaryGradeInfo), salaryGradeInfo, suggested, attendance: attendanceCounts });
    }

    res.json({
      profile,
      profileSource: profile ? "salary_profile" : "employee_record",
      salaryGradeInfo,
      attendance: attendanceCounts,
      leavePayroll: payrollResolution.leavePayroll,
      computation: result.computation,
      suggested
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const getSalaryRecords = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const campusFilter = buildCampusFilter(scope, req.query.campus ?? req.query.department);

    if (campusFilter === "__invalid__") {
      return res.status(400).json({ message: "Invalid office filter." });
    }

    const where = {};

    if (campusFilter) {
      where.campus = campusFilter;
    }

    const monthRange = req.query.month && req.query.year
      ? buildMonthRange(req.query.month, req.query.year)
      : null;

    if ((req.query.month || req.query.year) && !monthRange) {
      return res.status(400).json({ message: "Invalid month/year filter." });
    }

    if (monthRange) {
      where.payPeriodEnd = {
        [Op.gte]: monthRange.start,
        [Op.lt]: monthRange.endExclusive
      };
    }

    const searchFilter = String(req.query.search || "").trim();

    if (searchFilter) {
      where[Op.or] = [
        {
          employeeName: {
            [Op.like]: `%${searchFilter}%`
          }
        },
        {
          employeeBiometricId: {
            [Op.like]: `%${searchFilter}%`
          }
        }
      ];
    }

    const statusFilter = String(req.query.status || "").trim().toLowerCase();

    if (statusFilter) {
      if (!VALID_SALARY_STATUSES.includes(statusFilter)) {
        return res.status(400).json({ message: "Invalid salary status filter." });
      }

      where.status = statusFilter;
    }

    const records = await SalaryRecord.findAll({
      where,
      order: [["payPeriodEnd", "DESC"], ["id", "DESC"]]
    });

    res.json({ records });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const createSalaryRecord = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const employeeName = String(req.body?.employeeName || "").trim();
    const employeeBiometricId = String(req.body?.employeeBiometricId || "").trim();
    const payPeriodStart = String(req.body?.payPeriodStart || "").trim();
    const payPeriodEnd = String(req.body?.payPeriodEnd || "").trim();
    const status = String(req.body?.status || "pending").trim().toLowerCase();
    const employeeCategory = String(req.body?.employeeCategory || "").trim().toLowerCase();

    if (!employeeName) {
      return res.status(400).json({ message: "Employee name is required." });
    }

    if (!payPeriodStart.match(/^\d{4}-\d{2}-\d{2}$/) || !payPeriodEnd.match(/^\d{4}-\d{2}-\d{2}$/)) {
      return res.status(400).json({ message: "Pay period dates must be YYYY-MM-DD." });
    }

    if (!VALID_SALARY_STATUSES.includes(status)) {
      return res.status(400).json({ message: "Salary status must be pending or paid." });
    }

    if (!VALID_EMPLOYEE_CATEGORIES.includes(employeeCategory)) {
      return res.status(400).json({ message: "Employee category must be regular, cos, or job_order." });
    }

    const bodyCampus = normalizeCampusValue(req.body?.campus || req.body?.department || "");
    const campus = bodyCampus;

    if (!VALID_CAMPUSES.includes(campus)) {
      return res.status(400).json({ message: "Office is required and must be valid." });
    }

    const payrollResolution = employeeBiometricId
      ? await resolvePayrollAttendance({ employeeBiometricId, payPeriodStart, payPeriodEnd })
      : null;
    if (status === "paid" && payrollResolution) {
      const issue = payrollFinalizationIssue(payrollResolution);
      if (issue) return res.status(409).json({ message: issue, leavePayroll: payrollResolution.leavePayroll });
    }

    const { payload: pricedPayload, salaryGradeInfo } = await withAssignedSalary({
      ...(req.body || {}),
      employeeBiometricId,
      employeeCategory,
      payPeriodStart,
      ...(payrollResolution?.payrollData || {})
    });
    const result = computeSalaryBreakdown(pricedPayload, {}, (await getDeductionSettings()).settings);

    if (result.error) {
      return res.status(400).json({ message: explainSalaryError(result.error, pricedPayload, salaryGradeInfo), salaryGradeInfo });
    }

    const computation = result.computation;
    const {
      approvedPaidLeaveDays: _approvedPaidLeaveDays,
      unpaidLeaveDays: _unpaidLeaveDays,
      pendingLeaveDays: _pendingLeaveDays,
      unresolvedAttendanceDays: _unresolvedAttendanceDays,
      absenceDeduction: _absenceDeduction,
      ...persistedComputation
    } = computation;

    const created = await SalaryRecord.create({
      employeeName,
      employeeBiometricId: employeeBiometricId || null,
      employeeCategory,
      campus,
      payPeriodStart,
      payPeriodEnd,
      ...persistedComputation,
      status,
      processedBy: req.user.id
    });

    res.status(201).json({ record: created, salaryGradeInfo, leavePayroll: payrollResolution?.leavePayroll || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const updateSalaryRecord = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const record = await SalaryRecord.findByPk(req.params.id);

    if (!record) {
      return res.status(404).json({ message: "Salary record not found." });
    }

    const employeeName = String(req.body?.employeeName || record.employeeName).trim();
    const employeeBiometricId = String(req.body?.employeeBiometricId ?? record.employeeBiometricId ?? "").trim();
    const payPeriodStart = String(req.body?.payPeriodStart || record.payPeriodStart).trim();
    const payPeriodEnd = String(req.body?.payPeriodEnd || record.payPeriodEnd).trim();
    const status = String(req.body?.status || record.status).trim().toLowerCase();
    const employeeCategory = String(req.body?.employeeCategory || record.employeeCategory || "regular").trim().toLowerCase();

    if (!employeeName) {
      return res.status(400).json({ message: "Employee name is required." });
    }

    if (!payPeriodStart.match(/^\d{4}-\d{2}-\d{2}$/) || !payPeriodEnd.match(/^\d{4}-\d{2}-\d{2}$/)) {
      return res.status(400).json({ message: "Pay period dates must be YYYY-MM-DD." });
    }

    if (!VALID_SALARY_STATUSES.includes(status)) {
      return res.status(400).json({ message: "Salary status must be pending or paid." });
    }

    if (!VALID_EMPLOYEE_CATEGORIES.includes(employeeCategory)) {
      return res.status(400).json({ message: "Employee category must be regular, cos, or job_order." });
    }

    const requestedCampus = normalizeCampusValue(req.body?.campus || req.body?.department || record.campus);
    const campus = requestedCampus;

    if (!VALID_CAMPUSES.includes(campus)) {
      return res.status(400).json({ message: "Office must be a valid option." });
    }

    const payrollResolution = employeeBiometricId
      ? await resolvePayrollAttendance({ employeeBiometricId, payPeriodStart, payPeriodEnd })
      : null;
    if (status === "paid" && payrollResolution) {
      const issue = payrollFinalizationIssue(payrollResolution);
      if (issue) return res.status(409).json({ message: issue, leavePayroll: payrollResolution.leavePayroll });
    }

    const result = computeSalaryBreakdown({ ...(req.body || {}), ...(payrollResolution?.payrollData || {}) }, {
      employeeCategory: record.employeeCategory,
      salaryGrade: record.salaryGrade,
      salaryGradeAmount: record.salaryGradeAmount,
      workingDays: record.workingDays,
      presentDays: record.presentDays,
      absentDays: record.absentDays,
      holidayDays: record.holidayDays,
      dailyRate: record.dailyRate,
      autoGovernmentDeductions: record.autoGovernmentDeductions,
      deductionOptions: record.deductionOptions,
      payPeriodStart,
      payPeriodEnd,
      allowance: record.allowance,
      overtimeHours: record.overtimeHours,
      overtimeRate: record.overtimeRate,
      taxDeduction: record.taxDeduction,
      sssDeduction: record.sssDeduction,
      gsisDeduction: record.gsisDeduction,
      philhealthDeduction: record.philhealthDeduction,
      pagibigDeduction: record.pagibigDeduction,
      otherDeduction: record.otherDeduction
    }, (await getDeductionSettings()).settings);

    if (result.error) {
      return res.status(400).json({ message: result.error });
    }

    const computation = result.computation;

    record.employeeName = employeeName;
    record.employeeBiometricId = employeeBiometricId || null;
    record.employeeCategory = employeeCategory;
    record.campus = campus;
    record.payPeriodStart = payPeriodStart;
    record.payPeriodEnd = payPeriodEnd;
    record.status = status;
    record.basicSalary = computation.basicSalary;
    record.allowance = computation.allowance;
    record.overtimeHours = computation.overtimeHours;
    record.overtimeRate = computation.overtimeRate;
    record.overtimePay = computation.overtimePay;
    record.taxDeduction = computation.taxDeduction;
    record.sssDeduction = computation.sssDeduction;
    record.gsisDeduction = computation.gsisDeduction;
    record.philhealthDeduction = computation.philhealthDeduction;
    record.pagibigDeduction = computation.pagibigDeduction;
    record.otherDeduction = computation.otherDeduction;
    record.autoGovernmentDeductions = computation.autoGovernmentDeductions;
    record.deductionOptions = computation.deductionOptions;
    record.deductionBreakdown = computation.deductionBreakdown;
    record.employerContribution = computation.employerContribution;
    record.grossSalary = computation.grossSalary;
    record.totalDeduction = computation.totalDeduction;
    record.netSalary = computation.netSalary;
    await record.save();

    res.json({ record, leavePayroll: payrollResolution?.leavePayroll || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const deleteSalaryRecord = async (req, res) => {
  try {
    const scope = await getRequesterScope(req.user.id);

    if (!scope.requester) {
      return res.status(401).json({ message: "Unauthorized request." });
    }

    const record = await SalaryRecord.findByPk(req.params.id);

    if (!record) {
      return res.status(404).json({ message: "Salary record not found." });
    }

    await record.destroy();
    res.json({ message: "Salary record deleted." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
