import crypto from "node:crypto";
import { Op } from "sequelize";
import EmployeeDeduction from "../models/EmployeeDeduction.js";
import SalaryRecord from "../models/SalaryRecord.js";
import StaffNotification from "../models/StaffNotification.js";
import User from "../models/User.js";
import { PAYROLL_PREPARER_ROLES } from "../middleware/payrollPreparerOnly.js";
import { getDeductionSettings } from "../utils/deductionSettingsService.js";
import { getPayslipSettings } from "../utils/organizationSettingsService.js";
import { normalizeDeductionOptions } from "../utils/governmentDeductions.js";
import { allocateStandingDeductions, isDeductionActive } from "../utils/payslipDeductions.js";
import {
  applyBatchOverrides,
  batchRowFlags,
  buildPayslipInputs,
  formatPeriodLabel,
  parsePayPeriod,
  sanitizeBatchOverrides
} from "../utils/payrollBatch.js";
import {
  VALID_CAMPUSES,
  VALID_EMPLOYEE_CATEGORIES,
  computeSalaryBreakdown,
  explainSalaryError,
  getRequesterScope,
  normalizeCampusValue,
  resolvePayrollAttendance,
  resolvePayslipDefaults,
  withAssignedSalary
} from "./accountingController.js";

const MAX_BATCH_ROWS = 500;

// Fields computed for the review screen that are not SalaryRecord columns.
const TRANSIENT_FIELDS = [
  "approvedPaidLeaveDays",
  "unpaidLeaveDays",
  "pendingLeaveDays",
  "unresolvedAttendanceDays",
  "inferredAbsentDays",
  "absenceDeduction",
  "dayEquivalent",
  "miscDeduction"
];

const money = (value) => Math.round((Number(value) || 0) * 100) / 100;

/** Active standing deductions (loans etc.) of several employees, by biometric id. */
const loadStandingDeductions = async (biometricIds) => {
  const ids = [...new Set(biometricIds.map((id) => String(id).trim()).filter(Boolean))];
  if (!ids.length) return new Map();
  const rows = await EmployeeDeduction.findAll({ where: { employeeBiometricId: { [Op.in]: ids }, active: true } });
  const map = new Map();
  for (const row of rows) {
    const key = String(row.employeeBiometricId).trim();
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ ...row.toJSON(), monthlyAmount: Number(row.monthlyAmount || 0) });
  }
  return map;
};

const todayIso = () => new Date().toISOString().slice(0, 10);

const peso = (value) => `₱${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Office scope for batch payroll. Admin and Accounting may pick any office
 * (or all); HR is limited to their own office.
 */
export const resolveBatchScope = async (req, requestedCampus) => {
  const scope = await getRequesterScope(req.user.id);
  if (!scope.requester) return { status: 401, message: "Unauthorized request." };
  // The token role is checked by middleware; re-check the current role.
  if (!PAYROLL_PREPARER_ROLES.includes(scope.role)) return { status: 403, message: "Admin, HR or accounting access required." };
  const requested = normalizeCampusValue(requestedCampus);
  if (requested && requested !== "all" && !VALID_CAMPUSES.includes(requested)) {
    return { status: 400, message: "Invalid office filter." };
  }
  if (scope.role === "hr") {
    const own = normalizeCampusValue(scope.campus);
    if (!own) return { status: 403, message: "Your HR account has no office assigned." };
    if (requested && requested !== "all" && requested !== own) {
      return { status: 403, message: "HR can only prepare payroll for their own office." };
    }
    return { scope, campus: own };
  }
  return { scope, campus: requested && requested !== "all" ? requested : null };
};

export const findEmployees = async ({ campus, category, biometricIds }) => {
  const where = { employeeBiometricId: { [Op.ne]: null }, role: { [Op.ne]: "admin" } };
  if (campus) where.campus = campus;
  if (category) where.employeeCategory = category;
  if (biometricIds) where.employeeBiometricId = { [Op.in]: biometricIds };
  const users = await User.findAll({
    where,
    attributes: ["id", "CompleteName", "employeeBiometricId", "campus", "position", "employeeCategory", "isBanned"],
    order: [["CompleteName", "ASC"]]
  });
  return users.filter((user) => String(user.employeeBiometricId || "").trim() && !user.isBanned);
};

// Payslips that overlap the period: the same period, or e.g. a half-month
// payslip inside a month being paid as a whole (no one is paid twice).
const findExistingRecords = async (period, biometricIds) => {
  if (!biometricIds.length) return new Map();
  const records = await SalaryRecord.findAll({
    where: {
      employeeBiometricId: { [Op.in]: biometricIds },
      payPeriodStart: { [Op.lte]: period.end },
      payPeriodEnd: { [Op.gte]: period.start }
    },
    attributes: ["id", "employeeBiometricId", "payslipStatus", "netSalary", "payPeriodStart", "payPeriodEnd"],
    order: [["payPeriodStart", "ASC"]]
  });
  const byEmployee = new Map();
  for (const record of records) {
    const id = String(record.employeeBiometricId);
    const exact = String(record.payPeriodStart).slice(0, 10) === period.start && String(record.payPeriodEnd).slice(0, 10) === period.end;
    if (!byEmployee.has(id) || exact) byEmployee.set(id, record);
  }
  return byEmployee;
};

/**
 * Builds one review row: the suggested payslip for an employee,
 * with the reviewer's overrides applied.
 */
const buildBatchRow = async ({
  employee,
  period,
  deductionSettings,
  pera,
  existingRecord,
  overrides = {},
  standingDeductions = [],
  deductionTypes,
  minimumNetPay
}) => {
  const employeeBiometricId = String(employee.employeeBiometricId).trim();
  const defaults = await resolvePayslipDefaults(employeeBiometricId, period.start);
  const resolution = await resolvePayrollAttendance({
    employeeBiometricId,
    payPeriodStart: period.start,
    payPeriodEnd: period.end
  });
  const rawCategory = String(employee.employeeCategory || defaults?.employeeCategory || "regular").toLowerCase();
  const inputs = buildPayslipInputs({
    employeeCategory: VALID_EMPLOYEE_CATEGORIES.includes(rawCategory) ? rawCategory : "regular",
    defaults,
    pera,
    frequency: period.frequency,
    half: period.half
  });
  const inputValues = inputs;
  const base = {
    ...inputValues,
    deductionOptions: normalizeDeductionOptions(inputValues.deductionOptions, inputValues.employeeCategory, deductionSettings),
    employeeName: employee.CompleteName,
    employeeBiometricId,
    campus: normalizeCampusValue(employee.campus),
    payPeriodStart: period.start,
    payPeriodEnd: period.end,
    payFrequency: period.frequency,
    overtimeHours: 0,
    overtimeRate: 0,
    ...resolution.payrollData
  };
  const { payload: priced, salaryGradeInfo } = await withAssignedSalary(base, period.start);
  const payload = applyBatchOverrides(priced, overrides);
  const miscDeduction = money(payload.otherDeduction);

  // Pay after tax, contributions and one-time deductions; then the loans
  // and other standing deductions are taken in GAA order (see
  // payslipDeductions.js) without going below the minimum net pay.
  let result = computeSalaryBreakdown(payload, {}, deductionSettings);
  let allocation = { items: [], undeducted: [], total: 0 };
  let suggestedItems = {};
  if (!result.error && result.computation) {
    const allocate = (itemOverrides) => allocateStandingDeductions({
      deductions: standingDeductions,
      types: deductionTypes,
      periodStart: period.start,
      share: period.share,
      netBeforeLoans: result.computation.netSalary,
      minimumNetPay,
      overrides: itemOverrides
    });
    const baseline = allocate({});
    allocation = overrides.items && Object.keys(overrides.items).length ? allocate(overrides.items) : baseline;
    suggestedItems = Object.fromEntries([
      ...baseline.items.map((item) => [`item_${item.deductionId}`, item.amount]),
      ...baseline.undeducted.map((item) => [`item_${item.deductionId}`, 0])
    ]);
    if (allocation.items.length || allocation.undeducted.length) {
      result = computeSalaryBreakdown({ ...payload, otherDeduction: money(miscDeduction + allocation.total) }, {}, deductionSettings);
    }
    if (result.computation) {
      result.computation.miscDeduction = miscDeduction;
      result.computation.deductionItems = allocation.items.length ? allocation.items : null;
      result.computation.undeductedItems = allocation.undeducted.length ? allocation.undeducted : null;
    }
  }
  const error = result.error ? explainSalaryError(result.error, payload, salaryGradeInfo) : "";
  const flags = batchRowFlags({
    resolution,
    existingRecord,
    error,
    period,
    today: todayIso(),
    hasAccount: Boolean(employee.id),
    computation: result.computation,
    undeducted: allocation.undeducted,
    minimumNetPay: Number(minimumNetPay || 0) * period.share
  });
  const leave = resolution.leavePayroll || {};

  return {
    userId: employee.id,
    employeeName: employee.CompleteName,
    employeeBiometricId,
    campus: base.campus,
    position: employee.position || "",
    employeeCategory: payload.employeeCategory,
    salaryGradeInfo,
    defaultsSource: defaults?.source || null,
    attendance: {
      workingDays: resolution.payrollData.workingDays,
      presentDays: resolution.payrollData.presentDays,
      absentDays: leave.absentDays || 0,
      approvedPaidLeaveDays: leave.approvedPaidLeaveDays || 0,
      unpaidLeaveDays: leave.unpaidLeaveDays || 0,
      pendingLeaveDays: leave.pendingLeaveDays || 0,
      unresolvedAttendanceDays: leave.unresolvedAttendanceDays || 0,
      payablePresentDays: resolution.payrollData.payablePresentDays || 0,
      lateDays: resolution.payrollData.lateDays || 0,
      undertimeMinutes: resolution.payrollData.undertimeMinutes || 0
    },
    // Values the reviewer starts from (before their edits).
    suggested: {
      pera: priced.pera,
      allowance: priced.allowance,
      overtimeHours: 0,
      overtimeRate: 0,
      otherDeduction: priced.otherDeduction,
      dailyRate: priced.dailyRate,
      deductedDays: Number(((leave.unpaidLeaveDays || 0) + (leave.absentDays || 0)).toFixed(2)),
      paidDays: resolution.payrollData.payablePresentDays || 0,
      autoGovernmentDeductions: priced.autoGovernmentDeductions,
      taxDeduction: priced.taxDeduction,
      sssDeduction: priced.sssDeduction,
      gsisDeduction: priced.gsisDeduction,
      philhealthDeduction: priced.philhealthDeduction,
      pagibigDeduction: priced.pagibigDeduction,
      ...suggestedItems
    },
    // Standing deductions active this month (loans etc.), with what this
    // payslip takes for each.
    standingDeductions: standingDeductions
      .filter((deduction) => isDeductionActive(deduction, period.start))
      .map((deduction) => ({
        id: deduction.id,
        typeId: deduction.typeId,
        reference: deduction.reference || "",
        monthlyAmount: deduction.monthlyAmount,
        periodAmount: money(deduction.monthlyAmount * period.share),
        endMonth: deduction.endMonth || null
      })),
    overrides,
    computation: result.computation || null,
    error,
    flags,
    existingRecordId: existingRecord?.id || null,
    existingStatus: existingRecord?.payslipStatus || null,
    canCreate: !flags.some((flag) => flag.level === "block")
  };
};

const sumRows = (rows) => rows.reduce((totals, row) => {
  if (!row.computation || !row.canCreate) return totals;
  totals.count += 1;
  totals.gross += Number(row.computation.grossSalary || 0) + Number(row.computation.overtimePay || 0);
  totals.deductions += Number(row.computation.totalDeduction || 0);
  totals.net += Number(row.computation.netSalary || 0);
  totals.employerShare += Number(row.computation.employerContribution || 0);
  return totals;
}, { count: 0, gross: 0, deductions: 0, net: 0, employerShare: 0 });

const summarize = (rows) => {
  const totals = sumRows(rows);
  for (const key of ["gross", "deductions", "net", "employerShare"]) totals[key] = Number(totals[key].toFixed(2));
  return totals;
};

const readPeriod = (body) => parsePayPeriod({
  year: body?.year,
  month: body?.month,
  half: body?.half,
  payPeriodStart: body?.payPeriodStart,
  payPeriodEnd: body?.payPeriodEnd
});

/**
 * POST /api/payroll/batch/preview
 * { year, month, half } or { payPeriodStart, payPeriodEnd },
 * campus?, employeeCategory?, employeeBiometricIds?, overrides? { [biometricId]: {...} }
 * half 0 = the whole month (default), 1 = 1st–15th, 2 = 16th–end.
 * Returns the suggested payslips for review. Nothing is saved.
 */
export const previewPayrollBatch = async (req, res) => {
  try {
    const period = readPeriod(req.body);
    if (!period) {
      return res.status(400).json({ message: "Choose a pay period: a whole month, the 1st–15th or the 16th–end of a month." });
    }
    const access = await resolveBatchScope(req, req.body?.campus);
    if (access.status) return res.status(access.status).json({ message: access.message });

    const category = String(req.body?.employeeCategory || "").trim().toLowerCase();
    if (category && category !== "all" && !VALID_EMPLOYEE_CATEGORIES.includes(category)) {
      return res.status(400).json({ message: "Employee category must be regular, cos, or job_order." });
    }
    const requestedIds = Array.isArray(req.body?.employeeBiometricIds)
      ? req.body.employeeBiometricIds.map((id) => String(id).trim()).filter(Boolean).slice(0, MAX_BATCH_ROWS)
      : null;

    const employees = await findEmployees({
      campus: access.campus,
      category: category && category !== "all" ? category : null,
      biometricIds: requestedIds
    });
    if (employees.length > MAX_BATCH_ROWS) {
      return res.status(400).json({ message: `Too many employees (${employees.length}). Filter by office to stay under ${MAX_BATCH_ROWS}.` });
    }
    const existing = await findExistingRecords(period, employees.map((employee) => String(employee.employeeBiometricId).trim()));
    const { settings: deductionSettings } = await getDeductionSettings();
    const { payslip: { pera, deductionTypes, minimumNetPay } } = await getPayslipSettings();
    const overridesById = req.body?.overrides && typeof req.body.overrides === "object" ? req.body.overrides : {};
    const standing = await loadStandingDeductions(employees.map((employee) => String(employee.employeeBiometricId).trim()));

    const rows = [];
    for (const employee of employees) {
      const id = String(employee.employeeBiometricId).trim();
      const { overrides, errors } = sanitizeBatchOverrides(overridesById[id]);
      const row = await buildBatchRow({
        employee, period, deductionSettings, pera, existingRecord: existing.get(id), overrides,
        standingDeductions: standing.get(id) || [], deductionTypes, minimumNetPay
      });
      if (errors.length) {
        row.flags.unshift({ level: "block", code: "invalid_edit", message: errors.join(" ") });
        row.canCreate = false;
      }
      rows.push(row);
    }

    res.json({ period, campus: access.campus, rows, totals: summarize(rows) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * POST /api/payroll/batch
 * { payPeriodStart, payPeriodEnd, campus?, rows: [{ employeeBiometricId, overrides }] }
 * Saves the reviewed payslips as drafts. Every row is recomputed on the
 * server from attendance + the reviewer's edits; employees who already have
 * a payslip for the period are skipped.
 */
export const createPayrollBatch = async (req, res) => {
  try {
    const period = readPeriod(req.body);
    if (!period) {
      return res.status(400).json({ message: "Choose a pay period: a whole month, the 1st–15th or the 16th–end of a month." });
    }
    const access = await resolveBatchScope(req, req.body?.campus);
    if (access.status) return res.status(access.status).json({ message: access.message });

    const inputRows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!inputRows.length) return res.status(400).json({ message: "Select at least one employee to create payslips for." });
    if (inputRows.length > MAX_BATCH_ROWS) return res.status(400).json({ message: `A batch can have at most ${MAX_BATCH_ROWS} payslips.` });

    const ids = [...new Set(inputRows.map((row) => String(row?.employeeBiometricId || "").trim()).filter(Boolean))];
    const employees = await findEmployees({ campus: access.campus, biometricIds: ids });
    const employeeById = new Map(employees.map((employee) => [String(employee.employeeBiometricId).trim(), employee]));
    const existing = await findExistingRecords(period, ids);
    const { settings: deductionSettings } = await getDeductionSettings();
    const { payslip: { pera, deductionTypes, minimumNetPay } } = await getPayslipSettings();
    const standing = await loadStandingDeductions(ids);
    const batchId = `B${period.start.replace(/-/g, "")}-${crypto.randomBytes(3).toString("hex")}`;

    const created = [];
    const skipped = [];
    const failed = [];
    const seen = new Set();

    for (const input of inputRows) {
      const id = String(input?.employeeBiometricId || "").trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const employee = employeeById.get(id);
      if (!employee) {
        failed.push({ employeeBiometricId: id, message: access.campus ? "Employee not found in your office." : "Employee not found." });
        continue;
      }
      if (existing.get(id)) {
        const found = existing.get(id);
        const exact = String(found.payPeriodStart).slice(0, 10) === period.start && String(found.payPeriodEnd).slice(0, 10) === period.end;
        skipped.push({
          employeeBiometricId: id,
          employeeName: employee.CompleteName,
          message: exact ? "A payslip for this period already exists." : "A payslip already covers part of this period."
        });
        continue;
      }
      const { overrides, errors } = sanitizeBatchOverrides(input?.overrides);
      if (errors.length) {
        failed.push({ employeeBiometricId: id, employeeName: employee.CompleteName, message: errors.join(" ") });
        continue;
      }
      const row = await buildBatchRow({
        employee, period, deductionSettings, pera, overrides,
        standingDeductions: standing.get(id) || [], deductionTypes, minimumNetPay
      });
      if (!row.computation || row.error) {
        failed.push({ employeeBiometricId: id, employeeName: employee.CompleteName, message: row.error || "Could not compute this payslip." });
        continue;
      }
      const persisted = { ...row.computation };
      TRANSIENT_FIELDS.forEach((field) => delete persisted[field]);
      const record = await SalaryRecord.create({
        ...persisted,
        employeeName: employee.CompleteName,
        employeeBiometricId: id,
        campus: row.campus,
        payPeriodStart: period.start,
        payPeriodEnd: period.end,
        payFrequency: period.frequency,
        status: "pending",
        payslipStatus: "draft",
        userId: employee.id,
        batchId,
        remarks: overrides.remarks || null,
        processedBy: req.user.id
      });
      created.push({ id: record.id, employeeBiometricId: id, employeeName: employee.CompleteName, netSalary: Number(record.netSalary) });
    }

    res.status(created.length ? 201 : 200).json({
      batchId,
      period,
      created,
      skipped,
      failed,
      totals: {
        count: created.length,
        net: Number(created.reduce((sum, row) => sum + row.netSalary, 0).toFixed(2))
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * GET /api/payroll/batch/records?payPeriodStart&payPeriodEnd&campus&payslipStatus
 * Payslips saved for a pay period (drafts and released).
 */
export const getPayrollBatchRecords = async (req, res) => {
  try {
    const period = readPeriod(req.query);
    if (!period) return res.status(400).json({ message: "Choose a pay period." });
    const access = await resolveBatchScope(req, req.query.campus);
    if (access.status) return res.status(access.status).json({ message: access.message });

    // Payslips inside the period: for a whole month that includes any
    // half-month payslips prepared earlier, so they can still be released.
    const where = { payPeriodStart: { [Op.gte]: period.start }, payPeriodEnd: { [Op.lte]: period.end } };
    if (access.campus) where.campus = access.campus;
    const status = String(req.query.payslipStatus || "").trim().toLowerCase();
    if (status === "draft" || status === "released") where.payslipStatus = status;

    const records = await SalaryRecord.findAll({ where, order: [["employeeName", "ASC"], ["payPeriodStart", "ASC"], ["id", "ASC"]] });
    // Positions for the printed payslip.
    const ids = [...new Set(records.map((record) => String(record.employeeBiometricId || "").trim()).filter(Boolean))];
    const people = ids.length
      ? await User.findAll({ where: { employeeBiometricId: { [Op.in]: ids } }, attributes: ["employeeBiometricId", "position"] })
      : [];
    const positions = new Map(people.map((person) => [String(person.employeeBiometricId).trim(), person.position || ""]));
    res.json({
      period,
      campus: access.campus,
      records: records.map((record) => ({ ...record.toJSON(), position: positions.get(String(record.employeeBiometricId || "").trim()) || "" }))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const scopedRecords = async (access, recordIds, extraWhere = {}) => {
  const where = { id: { [Op.in]: recordIds }, ...extraWhere };
  if (access.campus) where.campus = access.campus;
  return SalaryRecord.findAll({ where });
};

const readRecordIds = (body) => (Array.isArray(body?.recordIds)
  ? [...new Set(body.recordIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))].slice(0, MAX_BATCH_ROWS)
  : []);

/**
 * POST /api/payroll/batch/release { recordIds: [] }
 * Publishes draft payslips to the employees' accounts and notifies them.
 */
export const releasePayrollBatch = async (req, res) => {
  try {
    const access = await resolveBatchScope(req, req.body?.campus);
    if (access.status) return res.status(access.status).json({ message: access.message });
    const recordIds = readRecordIds(req.body);
    if (!recordIds.length) return res.status(400).json({ message: "Select the payslips to release." });

    const records = await scopedRecords(access, recordIds);
    const foundIds = new Set(records.map((record) => record.id));
    const released = [];
    const skipped = recordIds
      .filter((id) => !foundIds.has(id))
      .map((id) => ({ id, message: "Payslip not found or outside your office." }));
    const now = new Date();

    for (const record of records) {
      if (record.payslipStatus === "released") {
        skipped.push({ id: record.id, employeeName: record.employeeName, message: "Already released." });
        continue;
      }
      let userId = record.userId;
      if (!userId && record.employeeBiometricId) {
        const owner = await User.findOne({ where: { employeeBiometricId: record.employeeBiometricId }, attributes: ["id"] });
        userId = owner?.id || null;
      }
      record.payslipStatus = "released";
      record.releasedAt = now;
      record.releasedBy = req.user.id;
      record.userId = userId;
      await record.save();

      let notified = false;
      if (userId) {
        const label = formatPeriodLabel(record.payPeriodStart, record.payPeriodEnd);
        const deduplicationKey = `payslip:${record.id}`;
        const message = `Your payslip for ${label} is now available. Net pay: ${peso(record.netSalary)}. Open My Payslips to view or print it.`;
        const [notification, wasCreated] = await StaffNotification.findOrCreate({
          where: { deduplicationKey },
          defaults: { userId, type: "payslip", title: `Payslip released: ${label}`, message, deduplicationKey }
        });
        if (!wasCreated) await notification.update({ message, isRead: false });
        notified = true;
      }
      released.push({ id: record.id, employeeName: record.employeeName, notified });
    }

    res.json({ released, skipped });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * POST /api/payroll/batch/discard { recordIds: [] }
 * Deletes draft payslips (released payslips are kept).
 */
export const discardPayrollDrafts = async (req, res) => {
  try {
    const access = await resolveBatchScope(req, req.body?.campus);
    if (access.status) return res.status(access.status).json({ message: access.message });
    const recordIds = readRecordIds(req.body);
    if (!recordIds.length) return res.status(400).json({ message: "Select the draft payslips to discard." });
    const records = await scopedRecords(access, recordIds, { payslipStatus: "draft" });
    for (const record of records) await record.destroy();
    res.json({ discarded: records.map((record) => record.id) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// ---------------------------------------------------------------------------
// Employee self-service
// ---------------------------------------------------------------------------

const ownPayslipWhere = async (userId) => {
  const user = await User.findByPk(userId, { attributes: ["id", "employeeBiometricId"] });
  if (!user) return null;
  const owners = [{ userId: user.id }];
  const bio = String(user.employeeBiometricId || "").trim();
  if (bio) owners.push({ employeeBiometricId: bio, userId: null });
  return { payslipStatus: "released", [Op.or]: owners };
};

const PAYSLIP_ATTRIBUTES = { exclude: ["processedBy", "releasedBy", "batchId"] };

/** GET /api/payroll/my-payslips — released payslips of the signed-in user. */
export const getMyPayslips = async (req, res) => {
  try {
    const where = await ownPayslipWhere(req.user.id);
    if (!where) return res.status(401).json({ message: "Unauthorized request." });
    const payslips = await SalaryRecord.findAll({
      where,
      attributes: PAYSLIP_ATTRIBUTES,
      order: [["payPeriodEnd", "DESC"], ["id", "DESC"]],
      limit: 120
    });
    const employee = await User.findByPk(req.user.id, { attributes: ["CompleteName", "position", "campus", "employeeBiometricId"] });
    res.json({ payslips, employee });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/** GET /api/payroll/my-payslips/:id */
export const getMyPayslip = async (req, res) => {
  try {
    const where = await ownPayslipWhere(req.user.id);
    if (!where) return res.status(401).json({ message: "Unauthorized request." });
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ message: "Payslip not found." });
    const payslip = await SalaryRecord.findOne({ where: { ...where, id }, attributes: PAYSLIP_ATTRIBUTES });
    if (!payslip) return res.status(404).json({ message: "Payslip not found." });
    const user = await User.findByPk(req.user.id, { attributes: ["CompleteName", "position", "campus", "employeeBiometricId"] });
    res.json({ payslip, employee: user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
