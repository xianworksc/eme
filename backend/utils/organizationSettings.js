// Organization branding and payslip settings (pure; no database access).
//
// Organization: the name, contact details and logos shown across the app
// (sidebar, login page, reports, payslip header). Public, so the login page
// can show it before anyone signs in.
//
// Payslip: who certifies payslips (name, position, optional signature) and
// how PERA is paid (monthly amount and which employee categories get it),
// plus the loan / deduction lines printed on the payslip and the minimum net
// take-home pay (see payslipDeductions.js).

import {
  DEFAULT_MINIMUM_NET_PAY,
  normalizeDeductionTypes,
  normalizeMinimumNetPay,
  validateDeductionTypes,
  validateMinimumNetPay
} from "./payslipDeductions.js";

export const ORGANIZATION_KEY = "organization";
export const PAYSLIP_SETTINGS_KEY = "payslipSettings";

export const EMPLOYEE_CATEGORIES = ["regular", "cos", "job_order"];

export const DEFAULT_ORGANIZATION = Object.freeze({
  name: "Municipality of Bongabong",
  systemName: "Attendance & Payroll Management",
  address: "Bongabong, Oriental Mindoro",
  email: "",
  website: "",
  phone: "",
  emailDomain: "",
  logoUrl: null,
  secondaryLogoUrl: null
});

export const DEFAULT_PAYSLIP_SETTINGS = Object.freeze({
  title: "PAY SLIP",
  certifiedByName: "",
  certifiedByPosition: "",
  certifiedByLabel: "Certified correct",
  signatureUrl: null,
  // PERA (Personnel Economic Relief Allowance): ₱2,000 a month for regular
  // government employees (DBM). Paid half per semi-monthly pay period.
  pera: Object.freeze({ monthlyAmount: 2000, categories: Object.freeze(["regular"]) }),
  // Loan / deduction lines (GSIS, Pag-IBIG, bank and cooperative loans).
  deductionTypes: Object.freeze(normalizeDeductionTypes([])),
  // GAA: deductions may not bring the monthly net take-home pay below this.
  minimumNetPay: DEFAULT_MINIMUM_NET_PAY
});

const LIMITS = {
  name: 150,
  systemName: 120,
  address: 200,
  email: 120,
  website: 150,
  phone: 60,
  emailDomain: 100,
  title: 40,
  certifiedByName: 120,
  certifiedByPosition: 150,
  certifiedByLabel: 60
};

// Uploaded images are stored under /uploads/branding by the server; only
// those paths are accepted so a setting can never point at another site.
const IMAGE_PATH_RE = /^\/uploads\/branding\/[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif)$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DOMAIN_RE = /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/;

const text = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

const imagePath = (value) => {
  const path = text(value);
  return IMAGE_PATH_RE.test(path) ? path : null;
};

const money = (value) => Math.round((Number(value) || 0) * 100) / 100;

const parse = (raw) => {
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

/** Stored (or partial) organization settings → complete, safe values. */
export const normalizeOrganization = (raw) => {
  const input = parse(raw);
  const result = { ...DEFAULT_ORGANIZATION };
  for (const key of ["name", "systemName", "address", "email", "website", "phone"]) {
    if (input[key] !== undefined) result[key] = text(input[key]).slice(0, LIMITS[key]);
  }
  if (!result.name) result.name = DEFAULT_ORGANIZATION.name;
  if (input.emailDomain !== undefined) {
    const domain = text(input.emailDomain).toLowerCase().replace(/^@/, "");
    result.emailDomain = DOMAIN_RE.test(domain) ? domain : "";
  }
  if (input.logoUrl !== undefined) result.logoUrl = imagePath(input.logoUrl);
  if (input.secondaryLogoUrl !== undefined) result.secondaryLogoUrl = imagePath(input.secondaryLogoUrl);
  return result;
};

export const normalizePera = (raw) => {
  const input = raw && typeof raw === "object" ? raw : {};
  const amount = Number(input.monthlyAmount);
  const categories = Array.isArray(input.categories)
    ? [...new Set(input.categories.map((value) => String(value).toLowerCase()).filter((value) => EMPLOYEE_CATEGORIES.includes(value)))]
    : [...DEFAULT_PAYSLIP_SETTINGS.pera.categories];
  return {
    monthlyAmount: Number.isFinite(amount) && amount >= 0 ? money(Math.min(amount, 100000)) : DEFAULT_PAYSLIP_SETTINGS.pera.monthlyAmount,
    categories
  };
};

/** Stored (or partial) payslip settings → complete, safe values. */
export const normalizePayslipSettings = (raw) => {
  const input = parse(raw);
  const result = {
    ...DEFAULT_PAYSLIP_SETTINGS,
    pera: normalizePera(input.pera),
    deductionTypes: normalizeDeductionTypes(input.deductionTypes),
    minimumNetPay: normalizeMinimumNetPay(input.minimumNetPay)
  };
  for (const key of ["title", "certifiedByName", "certifiedByPosition", "certifiedByLabel"]) {
    if (input[key] !== undefined) result[key] = text(input[key]).slice(0, LIMITS[key]);
  }
  if (!result.title) result.title = DEFAULT_PAYSLIP_SETTINGS.title;
  if (input.signatureUrl !== undefined) result.signatureUrl = imagePath(input.signatureUrl);
  return result;
};

/** Validation messages for an organization update (empty when valid). */
export const validateOrganization = (raw = {}) => {
  const errors = [];
  if (raw.name !== undefined && !text(raw.name)) errors.push("Organization name is required.");
  for (const key of ["name", "systemName", "address", "email", "website", "phone", "emailDomain"]) {
    if (raw[key] !== undefined && text(raw[key]).length > LIMITS[key]) errors.push(`${key} must be at most ${LIMITS[key]} characters.`);
  }
  if (raw.email && !EMAIL_RE.test(text(raw.email))) errors.push("Email address is not valid.");
  if (raw.emailDomain) {
    const domain = text(raw.emailDomain).toLowerCase().replace(/^@/, "");
    if (!DOMAIN_RE.test(domain)) errors.push("Email domain must look like example.gov.ph.");
  }
  for (const key of ["logoUrl", "secondaryLogoUrl"]) {
    if (raw[key] && !imagePath(raw[key])) errors.push(`${key} must be an uploaded image.`);
  }
  return errors;
};

/** Validation messages for a payslip settings update (empty when valid). */
export const validatePayslipSettings = (raw = {}) => {
  const errors = [];
  for (const key of ["title", "certifiedByName", "certifiedByPosition", "certifiedByLabel"]) {
    if (raw[key] !== undefined && text(raw[key]).length > LIMITS[key]) errors.push(`${key} must be at most ${LIMITS[key]} characters.`);
  }
  if (raw.signatureUrl && !imagePath(raw.signatureUrl)) errors.push("signatureUrl must be an uploaded image.");
  if (raw.deductionTypes !== undefined) errors.push(...validateDeductionTypes(raw.deductionTypes));
  if (raw.minimumNetPay !== undefined) errors.push(...validateMinimumNetPay(raw.minimumNetPay));
  if (raw.pera !== undefined) {
    if (!raw.pera || typeof raw.pera !== "object") errors.push("PERA settings are not valid.");
    const amount = Number(raw.pera?.monthlyAmount);
    if (raw.pera?.monthlyAmount !== undefined && (raw.pera.monthlyAmount === "" || !Number.isFinite(amount) || amount < 0 || amount > 100000)) {
      errors.push("PERA monthly amount must be between 0 and 100,000.");
    }
    if (raw.pera?.categories !== undefined) {
      if (!Array.isArray(raw.pera.categories)) errors.push("PERA categories must be a list.");
      else if (raw.pera.categories.some((value) => !EMPLOYEE_CATEGORIES.includes(String(value).toLowerCase()))) {
        errors.push("PERA categories must be regular, cos or job_order.");
      }
    }
  }
  return errors;
};

/**
 * PERA for one pay period: the monthly amount × the share of the month the
 * period covers (½ for a semi-monthly half), or 0 when the employee's
 * category does not receive PERA.
 */
export const peraForPeriod = (pera, employeeCategory, periodShare = 0.5) => {
  const config = normalizePera(pera);
  if (!config.categories.includes(String(employeeCategory || "").toLowerCase())) return 0;
  return money(config.monthlyAmount * periodShare);
};

/**
 * PERA payable for a pay period. The whole month of PERA is paid with the
 * first half: half 0 (whole month) and half 1 (1st–15th) get the full monthly
 * amount, half 2 (16th–end) gets none.
 */
export const peraForHalf = (pera, employeeCategory, half = 0) => (
  Number(half) === 2 ? 0 : peraForPeriod(pera, employeeCategory, 1)
);
