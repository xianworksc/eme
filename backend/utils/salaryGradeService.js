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
