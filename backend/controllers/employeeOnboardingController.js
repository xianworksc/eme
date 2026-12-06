import bcrypt from "bcryptjs";
import { Op, fn, col, where } from "sequelize";
import User from "../models/User.js";
import {
  CREATABLE_ROLES,
  MAX_IMPORT_ROWS,
  buildUserAttributes,
  emailDomainOf,
  generateTemporaryPassword,
  normalizeOffice,
  planEmployeeImport,
  validateEmployeeInput
} from "../utils/employeeOnboarding.js";
import { getOrganizationSettings } from "../utils/organizationSettingsService.js";

// Email domain for generated addresses: the organization setting, else the
// domain of the person adding employees.
const resolveEmailDomain = async (requester) => {
  try {
    const { organization } = await getOrganizationSettings();
    if (organization.emailDomain) return organization.emailDomain;
  } catch {
    // fall back below
  }
  return emailDomainOf(requester?.email);
};

const BCRYPT_ROUNDS = 10;

const roleOf = (requester) => String(requester?.role || "").trim().toLowerCase();

const canManage = (requester, target) => {
  const role = roleOf(requester);
  if (role === "admin") return true;
  if (role !== "hr") return false;
  const requesterOffice = String(requester?.campus || "").trim().toLowerCase();
  return Boolean(requesterOffice)
    && requesterOffice === String(target?.campus || "").trim().toLowerCase()
    && String(target?.role || "").toLowerCase() !== "admin";
};

const summarizeUser = (user) => ({
  id: user.id,
  CompleteName: user.CompleteName,
  email: user.email,
  employeeBiometricId: user.employeeBiometricId,
  office: user.campus,
  employeeCategory: user.employeeCategory,
  position: user.position,
  role: user.role,
  salaryGrade: user.salaryGrade,
  salaryStep: user.salaryStep
});

const isUniqueError = (err) => err?.name === "SequelizeUniqueConstraintError";

const uniqueErrorMessage = (err) => {
  const fields = (err?.errors || []).map((item) => item.path).join(" ");
  if (/biometric/i.test(fields)) return "That employee ID is already assigned to someone else.";
  if (/email/i.test(fields)) return "That email already has an account.";
  return "An account with the same details already exists.";
};

/** Lower-cased emails / biometric IDs from `candidates` that already exist. */
const findExisting = async ({ emails = [], biometricIds = [] }) => {
  const conditions = [];
  if (emails.length) conditions.push(where(fn("LOWER", col("email")), { [Op.in]: emails }));
  if (biometricIds.length) conditions.push(where(fn("LOWER", col("employeeBiometricId")), { [Op.in]: biometricIds }));

  if (!conditions.length) {
    return { emails: new Set(), biometricIds: new Set() };
  }

  const rows = await User.findAll({
    where: { [Op.or]: conditions },
    attributes: ["email", "employeeBiometricId"],
    raw: true
  });

  return {
    emails: new Set(rows.map((row) => String(row.email || "").toLowerCase()).filter(Boolean)),
    biometricIds: new Set(rows.map((row) => String(row.employeeBiometricId || "").toLowerCase()).filter(Boolean))
  };
};

/**
 * POST /api/admin/employees
 * One step for admin/HR: creates the employee record and its login account
 * (verified, temporary password returned once so it can be handed over).
 */
export const createEmployee = async (req, res) => {
  try {
    const { value, errors, warnings } = validateEmployeeInput(req.body || {}, req.user);

    if (!value) {
      return res.status(400).json({ message: errors[0], errors });
    }

    const existing = await findExisting({
      emails: [value.email],
      biometricIds: [value.employeeBiometricId.toLowerCase()]
    });

    if (existing.biometricIds.has(value.employeeBiometricId.toLowerCase())) {
      return res.status(409).json({ message: `Employee ID ${value.employeeBiometricId} is already assigned to another employee.`, field: "biometricId" });
    }
    if (existing.emails.has(value.email)) {
      return res.status(409).json({ message: `${value.email} already has an account.`, field: "email" });
    }

    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS);
    const user = await User.create(buildUserAttributes(value, { passwordHash, createdBy: req.user?.id || null }));

    return res.status(201).json({
      message: `${user.CompleteName} was added. Their account is ready to use.`,
      employee: summarizeUser(user),
      temporaryPassword,
      warnings
    });
  } catch (err) {
    if (isUniqueError(err)) {
      return res.status(409).json({ message: uniqueErrorMessage(err) });
    }
    return res.status(500).json({ message: "Failed to add employee.", error: err.message });
  }
};

/**
 * POST /api/admin/employees/import  { rows: [{ header: value }], dryRun }
 * The browser reads the CSV/Excel file and sends its rows. With dryRun the
 * plan is returned without writing so admin/HR can review it; otherwise the
 * "ready" rows are created. Existing employees are always skipped.
 */
export const importEmployees = async (req, res) => {
  try {
    const rawRows = Array.isArray(req.body?.rows) ? req.body.rows : null;
    const dryRun = req.body?.dryRun === true || req.body?.dryRun === "true";

    if (!rawRows || rawRows.length === 0) {
      return res.status(400).json({ message: "The file has no employee rows." });
    }
    if (rawRows.length > MAX_IMPORT_ROWS) {
      return res.status(400).json({ message: `Upload at most ${MAX_IMPORT_ROWS} employees at a time (this file has ${rawRows.length}). Split the file and upload each part.` });
    }

    const emailDomain = await resolveEmailDomain(req.user);
    const firstPass = planEmployeeImport(rawRows, { requester: req.user, emailDomain });
    const existing = await findExisting({
      emails: [...new Set(firstPass.rows.map((row) => String(row.email || "").toLowerCase()).filter(Boolean))],
      biometricIds: [...new Set(firstPass.rows.map((row) => String(row.biometricId || "").toLowerCase()).filter(Boolean))]
    });

    // Generated emails get a numeric suffix on collision, so also reserve
    // existing addresses that share a generated prefix.
    const generatedPrefixes = firstPass.rows
      .filter((row) => row.value?.emailGenerated)
      .map((row) => row.value.email.split("@")[0]);
    if (generatedPrefixes.length && emailDomain) {
      const similar = await User.findAll({
        where: { [Op.or]: [...new Set(generatedPrefixes)].map((prefix) => ({ email: { [Op.like]: `${prefix}%@${emailDomain}` } })) },
        attributes: ["email"],
        raw: true
      });
      similar.forEach((row) => existing.emails.add(String(row.email).toLowerCase()));
    }

    const plan = planEmployeeImport(rawRows, { requester: req.user, existing, emailDomain });
    const publicRow = ({ value, ...row }) => row;

    if (dryRun) {
      return res.json({ dryRun: true, summary: plan.summary, rows: plan.rows.map(publicRow) });
    }

    const created = [];
    const rows = [];

    for (const row of plan.rows) {
      if (row.status !== "ready") {
        rows.push(publicRow(row));
        continue;
      }

      try {
        const temporaryPassword = generateTemporaryPassword();
        const passwordHash = await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS);
        const user = await User.create(buildUserAttributes(row.value, { passwordHash, createdBy: req.user?.id || null }));
        created.push({ ...summarizeUser(user), rowNumber: row.rowNumber, temporaryPassword });
        rows.push({ ...publicRow(row), status: "created" });
      } catch (err) {
        if (isUniqueError(err)) {
          rows.push({ ...publicRow(row), status: "skipped", reason: uniqueErrorMessage(err) });
        } else {
          rows.push({ ...publicRow(row), status: "error", reason: err.message });
        }
      }
    }

    const count = (status) => rows.filter((row) => row.status === status).length;

    return res.status(created.length ? 201 : 200).json({
      dryRun: false,
      message: created.length
        ? `${created.length} employee${created.length === 1 ? "" : "s"} added.`
        : "No new employees were added.",
      summary: {
        total: rows.length,
        created: count("created"),
        skipped: count("skipped"),
        errors: count("error")
      },
      rows,
      created
    });
  } catch (err) {
    return res.status(500).json({ message: "Failed to import employees.", error: err.message });
  }
};

/**
 * PUT /api/admin/users/:id/reset-password
 * Issues a new temporary password (shown once) for an employee who forgot
 * theirs or never received the first one.
 */
// Same rule as changing your own password in Settings.
const STRONG_PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/;

/**
 * PUT /api/admin/users/:id/reset-password (admin only)
 * Body { password } sets that password; an empty body issues a temporary
 * password, shown once. Either way a pending password request is cleared.
 */
export const resetEmployeePassword = async (req, res) => {
  try {
    const chosen = typeof req.body?.password === "string" ? req.body.password : "";
    if (chosen && !STRONG_PASSWORD_REGEX.test(chosen)) {
      return res.status(400).json({ message: "The password must be at least 8 characters and include uppercase, lowercase, number, and special character." });
    }
    const user = await User.findByPk(req.params.id);

    if (!user) {
      return res.status(404).json({ message: "Employee not found." });
    }
    if (Number(user.id) === Number(req.user?.id)) {
      return res.status(400).json({ message: "Change your own password from Settings." });
    }
    if (!canManage(req.user, user)) {
      return res.status(403).json({ message: "You can only manage employees within your office." });
    }

    const temporaryPassword = chosen ? "" : generateTemporaryPassword();
    user.password = await bcrypt.hash(chosen || temporaryPassword, BCRYPT_ROUNDS);
    user.passwordResetRequestedAt = null;
    await user.save();

    if (chosen) {
      return res.json({ message: `Password changed for ${user.CompleteName}. Give it to them privately.`, employee: summarizeUser(user) });
    }
    return res.json({
      message: `New temporary password issued for ${user.CompleteName}.`,
      employee: summarizeUser(user),
      temporaryPassword
    });
  } catch (err) {
    return res.status(500).json({ message: "Failed to reset password.", error: err.message });
  }
};

/** PUT /api/admin/users/:id/dismiss-password-request (admin only) — keep the current password. */
export const dismissPasswordRequest = async (req, res) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ message: "Employee not found." });
    user.passwordResetRequestedAt = null;
    await user.save();
    return res.json({ message: `Password request from ${user.CompleteName} dismissed.` });
  } catch (err) {
    return res.status(500).json({ message: "Failed to dismiss the request.", error: err.message });
  }
};

/** PUT /api/admin/users/:id/role { role }  (admin only) */
export const setUserRole = async (req, res) => {
  try {
    const role = String(req.body?.role || "").trim().toLowerCase();

    if (!CREATABLE_ROLES.includes(role)) {
      return res.status(400).json({ message: "Role must be Staff, HR, Accounting or Admin." });
    }

    const user = await User.findByPk(req.params.id);

    if (!user) {
      return res.status(404).json({ message: "Employee not found." });
    }
    if (Number(user.id) === Number(req.user?.id)) {
      return res.status(400).json({ message: "You cannot change your own role." });
    }

    user.role = role;
    await user.save();

    return res.json({ message: `${user.CompleteName} is now ${role === "hr" ? "HR" : role.charAt(0).toUpperCase() + role.slice(1)}.`, employee: summarizeUser(user) });
  } catch (err) {
    return res.status(500).json({ message: "Failed to change role.", error: err.message });
  }
};

/** GET /api/admin/employees/options — offices/roles the requester may use. */
export const getEmployeeFormOptions = async (req, res) => {
  const role = roleOf(req.user);
  const office = normalizeOffice(req.user?.campus);

  return res.json({
    lockedOffice: role === "hr" ? office : null,
    roles: role === "admin" ? CREATABLE_ROLES : ["staff"],
    emailDomain: await resolveEmailDomain(req.user)
  });
};
