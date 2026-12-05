import { Op } from "sequelize";
import EmployeeDeduction from "../models/EmployeeDeduction.js";
import User from "../models/User.js";
import { getPayslipSettings } from "../utils/organizationSettingsService.js";
import { deductionTier, isDeductionActive, normalizeDeductionTypes, sanitizeStandingDeduction } from "../utils/payslipDeductions.js";
import { normalizeCampusValue } from "./accountingController.js";
import { findEmployees, resolveBatchScope } from "./payrollBatchController.js";

// Standing salary deductions (loans etc.) per employee. Admin and accounting
// manage every office; HR only their own office.

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const currentMonth = () => new Date().toISOString().slice(0, 7);

const toJson = (deduction) => {
  const value = deduction.toJSON();
  return { ...value, monthlyAmount: Number(value.monthlyAmount || 0) };
};

/** The employee, if the requester may manage their deductions. */
const loadEmployee = async (req, employeeBiometricId) => {
  const access = await resolveBatchScope(req, null);
  if (access.status) return access;
  const id = String(employeeBiometricId || "").trim();
  if (!id) return { status: 400, message: "Choose an employee." };
  const employee = await User.findOne({
    where: { employeeBiometricId: id },
    attributes: ["id", "CompleteName", "employeeBiometricId", "campus", "position", "employeeCategory"]
  });
  if (!employee) return { status: 404, message: "Employee not found." };
  if (access.campus && normalizeCampusValue(employee.campus) !== access.campus) {
    return { status: 403, message: "HR can only manage deductions of employees in their own office." };
  }
  return { access, employee };
};

/**
 * GET /api/payroll/deductions/employees?campus&month
 * Employees in scope with their standing deductions active in `month`.
 */
export const listDeductionEmployees = async (req, res) => {
  try {
    const access = await resolveBatchScope(req, req.query.campus);
    if (access.status) return res.status(access.status).json({ message: access.message });
    const month = MONTH_RE.test(String(req.query.month || "")) ? req.query.month : currentMonth();
    const employees = await findEmployees({ campus: access.campus });
    const ids = employees.map((employee) => String(employee.employeeBiometricId).trim());
    const deductions = ids.length
      ? await EmployeeDeduction.findAll({ where: { employeeBiometricId: { [Op.in]: ids } } })
      : [];
    const byEmployee = new Map();
    for (const deduction of deductions) {
      const key = String(deduction.employeeBiometricId).trim();
      if (!byEmployee.has(key)) byEmployee.set(key, []);
      byEmployee.get(key).push(deduction);
    }
    res.json({
      month,
      campus: access.campus,
      employees: employees.map((employee) => {
        const id = String(employee.employeeBiometricId).trim();
        const list = byEmployee.get(id) || [];
        const active = list.filter((deduction) => isDeductionActive(deduction, `${month}-01`));
        return {
          employeeBiometricId: id,
          employeeName: employee.CompleteName,
          campus: employee.campus,
          position: employee.position || "",
          employeeCategory: employee.employeeCategory || "regular",
          totalCount: list.length,
          activeCount: active.length,
          monthlyTotal: Number(active.reduce((sum, deduction) => sum + Number(deduction.monthlyAmount || 0), 0).toFixed(2))
        };
      })
    });
  } catch (err) {
    res.status(500).json({ message: "Failed to load employees.", error: err.message });
  }
};

/** GET /api/payroll/deductions?employeeBiometricId= */
export const listEmployeeDeductions = async (req, res) => {
  try {
    const found = await loadEmployee(req, req.query.employeeBiometricId);
    if (found.status) return res.status(found.status).json({ message: found.message });
    const deductions = await EmployeeDeduction.findAll({
      where: { employeeBiometricId: String(found.employee.employeeBiometricId).trim() },
      order: [["id", "ASC"]]
    });
    // Same order payroll takes them in: GSIS / Pag-IBIG first, then by date incurred.
    const { payslip } = await getPayslipSettings();
    const groupOf = new Map(normalizeDeductionTypes(payslip.deductionTypes).map((type) => [type.id, type.group]));
    const sorted = deductions.map(toJson).sort((a, b) => (
      deductionTier(groupOf.get(a.typeId)) - deductionTier(groupOf.get(b.typeId))
      || String(a.dateIncurred || a.startMonth || "").localeCompare(String(b.dateIncurred || b.startMonth || ""))
      || a.id - b.id
    ));
    res.json({ employee: found.employee, deductions: sorted });
  } catch (err) {
    res.status(500).json({ message: "Failed to load deductions.", error: err.message });
  }
};

/** POST /api/payroll/deductions { employeeBiometricId, typeId, monthlyAmount, startMonth, endMonth?, dateIncurred?, reference?, remarks? } */
export const createEmployeeDeduction = async (req, res) => {
  try {
    const found = await loadEmployee(req, req.body?.employeeBiometricId);
    if (found.status) return res.status(found.status).json({ message: found.message });
    const { payslip } = await getPayslipSettings();
    const { value, errors } = sanitizeStandingDeduction(req.body, payslip.deductionTypes);
    if (errors.length) return res.status(400).json({ message: errors.join(" "), errors });
    const deduction = await EmployeeDeduction.create({
      ...value,
      employeeBiometricId: String(found.employee.employeeBiometricId).trim(),
      employeeName: found.employee.CompleteName,
      campus: normalizeCampusValue(found.employee.campus),
      createdBy: req.user.id,
      updatedBy: req.user.id
    });
    res.status(201).json({ message: "Deduction added.", deduction: toJson(deduction) });
  } catch (err) {
    res.status(500).json({ message: "Failed to add the deduction.", error: err.message });
  }
};

const loadDeduction = async (req) => {
  const deduction = await EmployeeDeduction.findByPk(Number(req.params.id) || 0);
  if (!deduction) return { status: 404, message: "Deduction not found." };
  const found = await loadEmployee(req, deduction.employeeBiometricId);
  if (found.status) return found;
  return { deduction, employee: found.employee };
};

/** PUT /api/payroll/deductions/:id */
export const updateEmployeeDeduction = async (req, res) => {
  try {
    const found = await loadDeduction(req);
    if (found.status) return res.status(found.status).json({ message: found.message });
    const { payslip } = await getPayslipSettings();
    const merged = { ...toJson(found.deduction), ...req.body };
    const { value, errors } = sanitizeStandingDeduction(merged, payslip.deductionTypes);
    if (errors.length) return res.status(400).json({ message: errors.join(" "), errors });
    await found.deduction.update({ ...value, updatedBy: req.user.id });
    res.json({ message: "Deduction saved.", deduction: toJson(found.deduction) });
  } catch (err) {
    res.status(500).json({ message: "Failed to save the deduction.", error: err.message });
  }
};

/**
 * DELETE /api/payroll/deductions/:id
 * Payslips keep their own copy of what was deducted, so removing a standing
 * deduction never changes a saved payslip.
 */
export const deleteEmployeeDeduction = async (req, res) => {
  try {
    const found = await loadDeduction(req);
    if (found.status) return res.status(found.status).json({ message: found.message });
    await found.deduction.destroy();
    res.json({ message: "Deduction removed." });
  } catch (err) {
    res.status(500).json({ message: "Failed to remove the deduction.", error: err.message });
  }
};
