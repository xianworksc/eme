import crypto from "crypto";
import {
  MAX_SALARY_GRADE,
  MIN_SALARY_GRADE,
  getStepCount,
  parseSalaryGrade,
  parseSalaryStep
} from "./salarySchedule.js";

/**
 * Shared rules for creating employees from the admin/HR "Add Employee" form
 * and the batch upload. Creating an employee always creates the login
 * account too (one Users row), so every rule here covers both.
 */

export const OFFICES = [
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

export const EMPLOYEE_CATEGORIES = ["regular", "cos", "job_order"];
export const CREATABLE_ROLES = ["staff", "hr", "accounting", "admin"];
export const MAX_IMPORT_ROWS = 500;

const compact = (value) => String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
const clean = (value) => String(value ?? "").trim().replace(/\s+/g, " ");

const OFFICE_LOOKUP = new Map(OFFICES.map((office) => [compact(office), office]));
OFFICE_LOOKUP.set("mayorsoffice", "mayor's office");
OFFICE_LOOKUP.set("mo", "mayor's office");
OFFICE_LOOKUP.set("vicemayorsoffice", "vice mayor office");
OFFICE_LOOKUP.set("vmo", "vice mayor office");
OFFICE_LOOKUP.set("sangguniangbayan", "sb");
OFFICE_LOOKUP.set("treasury", "treasurer");
OFFICE_LOOKUP.set("treasurersoffice", "treasurer");

export const normalizeOffice = (value) => OFFICE_LOOKUP.get(compact(value)) || null;

const CATEGORY_LOOKUP = new Map([
  ["regular", "regular"],
  ["permanent", "regular"],
  ["plantilla", "regular"],
  ["casual", "regular"],
  ["cos", "cos"],
  ["contractofservice", "cos"],
  ["contractual", "cos"],
  ["jo", "job_order"],
  ["joborder", "job_order"]
]);

export const normalizeCategory = (value) => CATEGORY_LOOKUP.get(compact(value)) || null;

const ROLE_LOOKUP = new Map([
  ["staff", "staff"],
  ["employee", "staff"],
  ["hr", "hr"],
  ["hrmo", "hr"],
  ["accounting", "accounting"],
  ["accountant", "accounting"],
  ["admin", "admin"],
  ["administrator", "admin"]
]);

export const normalizeRole = (value) => ROLE_LOOKUP.get(compact(value)) || null;

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const BIOMETRIC_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/;

// No look-alike characters (0/O, 1/l/I) so the password can be read aloud.
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const SYMBOLS = "#@$%&*!?";

const pick = (alphabet) => alphabet[crypto.randomInt(alphabet.length)];

/** 12-character temporary password that always passes STRONG_PASSWORD_REGEX. */
export const generateTemporaryPassword = (length = 12) => {
  const all = UPPER + LOWER + DIGITS + SYMBOLS;
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SYMBOLS)];

  while (chars.length < Math.max(8, length)) {
    chars.push(pick(all));
  }

  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = crypto.randomInt(index + 1);
    [chars[index], chars[swap]] = [chars[swap], chars[index]];
  }

  return chars.join("");
};

/**
 * Column aliases for batch upload headers (compared without spaces,
 * punctuation or case), so "Employee ID", "EMPNO" and "biometric_id" all work.
 */
const HEADER_ALIASES = {
  name: ["name", "fullname", "completename", "employeename", "employee"],
  firstName: ["firstname", "givenname", "first"],
  middleName: ["middlename", "middleinitial", "mi", "middle"],
  lastName: ["lastname", "surname", "familyname", "last"],
  suffix: ["suffix", "extension", "nameextension", "ext"],
  email: ["email", "emailaddress", "mail", "username", "loginemail"],
  biometricId: ["employeeid", "biometricid", "empno", "employeeno", "employeenumber", "empid", "idno", "idnumber", "biometric", "id"],
  office: ["office", "department", "departments", "campus", "offices", "dept", "college"],
  category: ["category", "employeecategory", "employmenttype", "employmentstatus", "type", "appointment", "natureofappointment"],
  position: ["position", "designation", "jobtitle", "title"],
  contactNumber: ["contactnumber", "contact", "contactno", "mobile", "mobilenumber", "phone", "phonenumber", "cellphone"],
  emergencyContact: ["emergencycontact", "emergencycontactnumber", "emergency", "incaseofemergency"],
  salaryGrade: ["salarygrade", "sg", "grade"],
  salaryStep: ["salarystep", "step", "stepincrement"],
  role: ["role", "accountrole", "access", "accesslevel"]
};

const ALIAS_TO_FIELD = Object.entries(HEADER_ALIASES).reduce((map, [field, aliases]) => {
  aliases.forEach((alias) => {
    if (!map.has(alias)) map.set(alias, field);
  });
  return map;
}, new Map());

export const mapHeaderToField = (header) => ALIAS_TO_FIELD.get(compact(header)) || null;

/** Turn a raw upload row ({ "Employee ID": "1001", ... }) into known fields. */
export const mapImportRow = (rawRow = {}) => {
  const mapped = {};

  Object.entries(rawRow || {}).forEach(([header, value]) => {
    const field = mapHeaderToField(header);
    if (field && mapped[field] === undefined && clean(value) !== "") {
      mapped[field] = value;
    }
  });

  if (!mapped.name && (mapped.firstName || mapped.lastName)) {
    const middle = clean(mapped.middleName);
    const middlePart = middle.length === 1 ? `${middle}.` : middle;
    mapped.name = [mapped.firstName, middlePart, mapped.lastName, mapped.suffix].map(clean).filter(Boolean).join(" ");
  }

  return mapped;
};

const titleCaseIfShouting = (name) => {
  if (name !== name.toUpperCase() || !/[A-Z]/.test(name)) return name;
  return name.toLowerCase().replace(/(^|[\s'.-])([a-zñ])/g, (match, lead, letter) => `${lead}${letter.toUpperCase()}`);
};

const slugForEmail = (value) =>
  String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.+|\.+$/g, "");

/** firstname.lastname style address used when a batch row has no email. */
export const suggestEmail = (name, domain) => {
  const parts = clean(name).split(" ").filter((part) => !/^[A-Za-z]\.?$/.test(part));
  const first = slugForEmail(parts[0] || "employee");
  const last = slugForEmail(parts.length > 1 ? parts[parts.length - 1] : "");
  const local = [first, last].filter(Boolean).join(".") || "employee";
  return `${local}@${domain}`;
};

export const emailDomainOf = (email) => {
  const domain = String(email || "").split("@")[1];
  return domain && domain.includes(".") ? domain.toLowerCase() : null;
};

const requesterRoleOf = (requester) => String(requester?.role || "").trim().toLowerCase();

/**
 * Validate and normalise one employee (form submission or mapped upload row).
 *
 * `requester` is the signed-in admin/HR (from the JWT). HR may only add
 * staff accounts to their own office; the office defaults to theirs.
 * Returns `{ value, errors, warnings }`; `value` is null when invalid.
 */
export const validateEmployeeInput = (input = {}, requester = {}, { allowGeneratedEmail = false, emailDomain = null } = {}) => {
  const errors = [];
  const warnings = [];
  const requesterRole = requesterRoleOf(requester);
  const isHr = requesterRole === "hr";
  const requesterOffice = normalizeOffice(requester?.campus);

  const name = titleCaseIfShouting(clean(input.name ?? input.CompleteName ?? input.completeName));
  if (!name) errors.push("Full name is required.");
  else if (name.length > 150) errors.push("Full name is too long.");

  const biometricId = clean(input.biometricId ?? input.employeeBiometricId);
  if (!biometricId) errors.push("Employee ID (biometric ID) is required.");
  else if (!BIOMETRIC_ID_REGEX.test(biometricId)) errors.push("Employee ID may only contain letters, numbers, dots, dashes or underscores.");

  let email = clean(input.email).toLowerCase();
  let emailGenerated = false;
  if (!email && allowGeneratedEmail && name && emailDomain) {
    email = suggestEmail(name, emailDomain);
    emailGenerated = true;
  }
  if (!email) errors.push("Email is required.");
  else if (!EMAIL_REGEX.test(email)) errors.push(`"${email}" is not a valid email address.`);

  const rawOffice = clean(input.office ?? input.campus ?? input.department);
  let office = rawOffice ? normalizeOffice(rawOffice) : null;
  if (rawOffice && !office) {
    errors.push(`Unknown office "${rawOffice}".`);
  } else if (!office && isHr && requesterOffice) {
    office = requesterOffice;
  } else if (!office) {
    errors.push("Office is required.");
  }
  if (office && isHr && office !== requesterOffice) {
    errors.push("HR can only add employees to their own office.");
  }

  const rawCategory = clean(input.category ?? input.employeeCategory);
  const category = normalizeCategory(rawCategory);
  if (!rawCategory) errors.push("Category is required (Regular, COS or Job Order).");
  else if (!category) errors.push(`Unknown category "${rawCategory}". Use Regular, COS or Job Order.`);

  const rawRole = clean(input.role);
  let role = rawRole ? normalizeRole(rawRole) : "staff";
  if (rawRole && !role) {
    errors.push(`Unknown role "${rawRole}". Use Staff, HR, Accounting or Admin.`);
    role = null;
  }
  if (role && isHr && role !== "staff") {
    errors.push("HR can only create Staff accounts.");
  }

  const rawGrade = clean(input.salaryGrade);
  const rawStep = clean(input.salaryStep);
  let salaryGrade = null;
  let salaryStep = null;
  if (rawGrade) {
    if (category === "job_order") {
      warnings.push("Job Order employees are paid a daily rate, so the salary grade was ignored.");
    } else {
      salaryGrade = parseSalaryGrade(rawGrade.replace(/^sg[-\s]*/i, ""));
      if (!salaryGrade) {
        errors.push(`Salary grade must be between ${MIN_SALARY_GRADE} and ${MAX_SALARY_GRADE}.`);
      } else {
        salaryStep = parseSalaryStep(rawStep || 1, salaryGrade);
        if (!salaryStep) {
          errors.push(`Step must be between 1 and ${getStepCount(salaryGrade)} for SG-${salaryGrade}.`);
          salaryGrade = null;
        }
      }
    }
  } else if (rawStep) {
    warnings.push("A step was given without a salary grade, so it was ignored.");
  }

  const position = clean(input.position).slice(0, 150) || null;
  const contactNumber = clean(input.contactNumber).slice(0, 50) || null;
  const emergencyContact = clean(input.emergencyContact).slice(0, 150) || null;

  if (emailGenerated) {
    warnings.push("No email in the file, so a login email was generated.");
  }

  if (errors.length > 0) {
    return { value: null, errors, warnings };
  }

  return {
    value: {
      CompleteName: name,
      email,
      emailGenerated,
      employeeBiometricId: biometricId,
      office,
      employeeCategory: category,
      role,
      position,
      contactNumber,
      emergencyContact,
      salaryGrade,
      salaryStep
    },
    errors,
    warnings
  };
};

/** Users-table attributes for a validated employee (account + employee record). */
export const buildUserAttributes = (value, { passwordHash, createdBy = null, now = new Date() } = {}) => ({
  CompleteName: value.CompleteName,
  email: value.email,
  password: passwordHash,
  employeeBiometricId: value.employeeBiometricId,
  // campus is the canonical office used for scoping/filters; college is
  // NOT NULL and kept in sync with it, matching self-registration.
  campus: value.office,
  college: value.office,
  department: value.office,
  employeeCategory: value.employeeCategory,
  role: value.role,
  position: value.position,
  contactNumber: value.contactNumber,
  emergencyContact: value.emergencyContact,
  verified: true,
  isBanned: false,
  salaryGrade: value.salaryGrade,
  salaryStep: value.salaryStep,
  salaryGradeUpdatedAt: value.salaryGrade ? now : null,
  salaryGradeUpdatedBy: value.salaryGrade ? createdBy : null
});

/**
 * Decide what happens to every upload row before anything is written.
 * `existing` holds lower-cased emails and biometric IDs already in the
 * database. Rows matching an existing employee, or repeating an earlier row
 * of the same file, are skipped (never updated).
 */
export const planEmployeeImport = (rawRows = [], { requester = {}, existing = {}, emailDomain = null } = {}) => {
  const existingEmails = existing.emails || new Set();
  const existingIds = existing.biometricIds || new Set();
  const seenEmails = new Map();
  const seenIds = new Map();

  const rows = rawRows.map((rawRow, index) => {
    const rowNumber = Number(rawRow?.__rowNumber) || index + 2;
    const mapped = mapImportRow(rawRow);
    const { value, errors, warnings } = validateEmployeeInput(mapped, requester, {
      allowGeneratedEmail: true,
      emailDomain
    });

    const preview = {
      rowNumber,
      name: value?.CompleteName || clean(mapped.name) || null,
      email: value?.email || clean(mapped.email).toLowerCase() || null,
      biometricId: value?.employeeBiometricId || clean(mapped.biometricId) || null,
      office: value?.office || clean(mapped.office) || null,
      category: value?.employeeCategory || clean(mapped.category) || null,
      position: value?.position || clean(mapped.position) || null,
      role: value?.role || clean(mapped.role) || null,
      salaryGrade: value?.salaryGrade || null,
      salaryStep: value?.salaryStep || null,
      warnings
    };

    // Rows that will not be created show the file's own email and no
    // warnings (a generated address would be misleading there).
    const asIs = { email: clean(mapped.email).toLowerCase() || null, warnings: [] };
    const idKey = String(preview.biometricId || "").toLowerCase();
    const emailKey = String(preview.email || "").toLowerCase();

    if (idKey && existingIds.has(idKey)) {
      return { ...preview, ...asIs, status: "skipped", reason: `Employee ID ${preview.biometricId} already exists.` };
    }
    if (emailKey && existingEmails.has(emailKey) && !value?.emailGenerated) {
      return { ...preview, ...asIs, status: "skipped", reason: `Email ${preview.email} already has an account.` };
    }
    if (idKey && seenIds.has(idKey)) {
      return { ...preview, ...asIs, status: "skipped", reason: `Duplicate of row ${seenIds.get(idKey)} (same employee ID).` };
    }
    if (emailKey && seenEmails.has(emailKey) && !value?.emailGenerated) {
      return { ...preview, ...asIs, status: "skipped", reason: `Duplicate of row ${seenEmails.get(emailKey)} (same email).` };
    }

    if (idKey) seenIds.set(idKey, rowNumber);

    if (!value) {
      if (emailKey) seenEmails.set(emailKey, rowNumber);
      return { ...preview, ...asIs, status: "error", reason: errors.join(" ") };
    }

    // Generated emails can collide (two "Juan Cruz"); add a number instead
    // of skipping the employee.
    let email = value.email;
    if (value.emailGenerated) {
      const [local, domain] = email.split("@");
      let counter = 2;
      while (existingEmails.has(email) || seenEmails.has(email)) {
        email = `${local}${counter}@${domain}`;
        counter += 1;
      }
    }
    seenEmails.set(email, rowNumber);

    return { ...preview, email, status: "ready", reason: null, value: { ...value, email } };
  });

  const count = (status) => rows.filter((row) => row.status === status).length;

  return {
    rows,
    summary: {
      total: rows.length,
      ready: count("ready"),
      skipped: count("skipped"),
      errors: count("error")
    }
  };
};
