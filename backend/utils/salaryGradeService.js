import AppSetting from "../models/AppSetting.js";
import User from "../models/User.js";
import {
  DEFAULT_SALARY_SCHEDULE_SETTINGS,
  lookupMonthlySalary,
  normalizeScheduleSettings
} from "./salarySchedule.js";

export const SALARY_SCHEDULE_SETTING_KEY = "salarySchedule";

/** Categories whose basic pay is derived from the salary grade amount. */
export const SALARY_GRADE_CATEGORIES = ["regular", "cos"];

export const getSalaryScheduleSettings = async () => {
  const setting = await AppSetting.findOne({ where: { key: SALARY_SCHEDULE_SETTING_KEY } });
  if (!setting?.value) {
    return { ...DEFAULT_SALARY_SCHEDULE_SETTINGS, updatedAt: null };
  }

  let parsed = {};
  try {
    parsed = JSON.parse(setting.value);
  } catch {
    parsed = {};
  }

  return { ...normalizeScheduleSettings(parsed), updatedAt: setting.updatedAt || null };
};

export const saveSalaryScheduleSettings = async (settings, userId) => {
  const normalized = normalizeScheduleSettings(settings);
  const value = JSON.stringify(normalized);
  const [setting, created] = await AppSetting.findOrCreate({
    where: { key: SALARY_SCHEDULE_SETTING_KEY },
    defaults: { value, updatedBy: userId || null }
  });

  if (!created) {
    setting.value = value;
    setting.updatedBy = userId || null;
    await setting.save();
  }

  return { ...normalized, updatedAt: setting.updatedAt || null };
};

/**
 * The salary assigned by HR/admin to an employee (by biometric ID), priced from
 * the schedule in effect on `date`. Returns null when no grade/step is assigned.
 */
export const resolveAssignedSalary = async ({ employeeBiometricId, date, settings } = {}) => {
  const biometricId = String(employeeBiometricId || "").trim();
  if (!biometricId) return null;

  const employee = await User.findOne({
    where: { employeeBiometricId: biometricId },
    attributes: ["id", "salaryGrade", "salaryStep"]
  });
  if (!employee?.salaryGrade || !employee?.salaryStep) return null;

  const effectiveSettings = settings || await getSalaryScheduleSettings();
  return lookupMonthlySalary({
    grade: employee.salaryGrade,
    step: employee.salaryStep,
    date,
    settings: effectiveSettings
  });
};

/**
 * Overrides the salary grade / amount of a payroll payload with the employee's
 * assigned grade and step. Job order pay stays on the daily rate (EO 64 does
 * not cover JO/COS engagements, but COS here is paid on a monthly rate).
 */
export const applyAssignedSalary = (payload, assigned) => {
  const category = String(payload?.employeeCategory || "regular").trim().toLowerCase();
  if (!assigned || !SALARY_GRADE_CATEGORIES.includes(category)) {
    return { payload, applied: false };
  }

  return {
    payload: {
      ...payload,
      salaryGrade: assigned.label,
      salaryGradeAmount: assigned.monthlySalary
    },
    applied: true
  };
};

export const describeAssignedSalary = (assigned, applied) =>
  assigned
    ? { ...assigned, appliedToComputation: Boolean(applied), source: "assigned" }
    : null;

/** Government overtime premiums (CSC-DBM JC No. 2, s. 2015). */
export const OVERTIME_PREMIUMS = Object.freeze({ ordinary: 1.25, restDay: 1.5 });

const money = (value) => Math.round(Number(value || 0) * 100) / 100;

/**
 * The pay basis for an employee, derived from the Salary Grade + Step HR
 * assigned: monthly rate, daily rate (monthly ÷ 22 working days) and hourly
 * rate (daily ÷ 8 hours). `status` tells the payroll form what to show:
 *  - "assigned"      regular/COS with a grade and step: pay comes from the SG
 *  - "missing_grade" regular/COS without a grade: HR must assign one (or the
 *                    payroll officer enters the monthly rate manually)
 *  - "daily_rate"    job order: paid on a daily rate, SG does not apply
 *  - "not_found"     no employee account has this biometric ID
 */
export const buildSalaryBasis = ({ employee, assigned, category } = {}) => {
  const employeeCategory = String(category || employee?.employeeCategory || "regular").trim().toLowerCase();
  const usesSalaryGrade = SALARY_GRADE_CATEGORIES.includes(employeeCategory);

  let status = "assigned";
  if (!employee) status = "not_found";
  else if (!usesSalaryGrade) status = "daily_rate";
  else if (!assigned) status = "missing_grade";

  const monthlySalary = usesSalaryGrade && assigned ? Number(assigned.monthlySalary) || 0 : 0;
  const dailyRate = money(monthlySalary / 22);
  const hourlyRate = money(dailyRate / 8);

  return {
    status,
    employeeCategory,
    usesSalaryGrade,
    employee: employee
      ? {
        id: employee.id,
        employeeName: employee.CompleteName ?? employee.employeeName ?? "",
        employeeBiometricId: String(employee.employeeBiometricId || "").trim(),
        employeeCategory: employee.employeeCategory || null,
        campus: employee.campus || null,
        position: employee.position || null,
        salaryGrade: employee.salaryGrade || null,
        salaryStep: employee.salaryStep || null
      }
      : null,
    assignedSalary: assigned || null,
    rates: monthlySalary > 0
      ? {
        monthly: monthlySalary,
        daily: dailyRate,
        hourly: hourlyRate,
        overtime: {
          ordinary: money(hourlyRate * OVERTIME_PREMIUMS.ordinary),
          restDay: money(hourlyRate * OVERTIME_PREMIUMS.restDay)
        }
      }
      : null
  };
};

/** Error text for regular/COS payroll when no SG and no manual amount exist. */
export const missingSalaryGradeMessage = (employeeName, category) => {
  const who = String(employeeName || "").trim() || "This employee";
  const kind = String(category || "").toLowerCase() === "cos" ? "COS" : "Regular";
  return `${who} has no Salary Grade/Step assigned. ${kind} pay is based on the employee's SG — ask HR/Admin to assign it on the Employees page, or enter the monthly rate manually.`;
};
