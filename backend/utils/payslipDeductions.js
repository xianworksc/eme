// Loans and other standing salary deductions (pure; no database access).
//
// Besides tax and the mandatory GSIS / Pag-IBIG / PhilHealth / SSS
// contributions (computed by governmentDeductions.js), an employee's payslip
// carries loan amortizations and other authorized deductions: GSIS and
// Pag-IBIG loans, Land Bank salary loans, cooperative loans, and so on.
//
// Each employee has "standing deductions" (one per loan: type, monthly
// amortization, start and optional end month, date incurred). Every payroll
// takes the ones active for the month, following the General Appropriations
// Act (FY 2026 General Provisions, Sec. 62 "Authorized Deductions"):
//  1. BIR, PhilHealth, GSIS and HDMF obligations come first: tax and the
//     mandatory contributions are always deducted, then GSIS and Pag-IBIG
//     loans;
//  2. the remaining obligations (banks, cooperatives, insurers, …) in the
//     order they were incurred;
//  3. no deduction may bring the monthly net take-home pay below ₱5,000
//     (configurable). A deduction that would is not taken at all (no
//     splitting) and is listed on the payslip as an undeducted obligation.

export const DEDUCTION_GROUPS = Object.freeze(["gsis", "hdmf", "other"]);
export const DEDUCTION_GROUP_LABELS = Object.freeze({ gsis: "GSIS", hdmf: "Pag-IBIG (HDMF)", other: "Other lenders" });

// The loan lines of the official payslip, in printed order.
export const DEFAULT_DEDUCTION_TYPES = Object.freeze([
  { id: "gsis_consolidated", label: "Salary/Consolidated Loan", group: "gsis" },
  { id: "gsis_policy_regular", label: "Policy Loan (Regular)", group: "gsis" },
  { id: "gsis_policy_optional", label: "Policy Loan (Optional)", group: "gsis" },
  { id: "gsis_uoli", label: "Unlimited Optional Life Insurance", group: "gsis" },
  { id: "gsis_emergency", label: "Emergency/Calamity Loan", group: "gsis" },
  { id: "gsis_mpl_lite", label: "Multi-Purpose Loan - Lite", group: "gsis" },
  { id: "gsis_gfal", label: "Financial Assistance Loan (GFAL)", group: "gsis" },
  { id: "gsis_mpl", label: "Multi-Purpose Loan", group: "gsis" },
  { id: "gsis_computer", label: "Computer Loan", group: "gsis" },
  { id: "gsis_solar", label: "Solar Energy Loan", group: "gsis" },
  { id: "gsis_ebike", label: "E-Bike Loan", group: "gsis" },
  { id: "hdmf_mp2", label: "Pag-IBIG Premium (MP2)", group: "hdmf" },
  { id: "hdmf_mpl", label: "Pag-IBIG Multi-purpose Loan", group: "hdmf" },
  { id: "hdmf_calamity", label: "Pag-IBIG Calamity Loan", group: "hdmf" },
  { id: "hdmf_housing", label: "Pag-IBIG Housing Loan", group: "hdmf" },
  { id: "lbp_salary_loan", label: "Land Bank of the Philippines Salary Loan", group: "other" },
  { id: "cooperative", label: "MCCCEC or PCCEC", group: "other" }
].map((type) => Object.freeze(type)));

export const DEFAULT_MINIMUM_NET_PAY = 5000;
export const MAX_DEDUCTION_TYPES = 60;
const TYPE_ID_RE = /^[a-z0-9_]{2,40}$/;
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const BUILT_IN_IDS = new Set(DEFAULT_DEDUCTION_TYPES.map((type) => type.id));

const money = (value) => Math.round((Number(value) || 0) * 100) / 100;
const text = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
const peso = (value) => `₱${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Priority tier: 1 = GSIS / Pag-IBIG (with BIR and PhilHealth), 2 = everyone else. */
export const deductionTier = (group) => (group === "gsis" || group === "hdmf" ? 1 : 2);

/**
 * Stored deduction types → complete list. Built-in types are always present
 * (an admin may rename or hide them); custom types are kept when valid.
 */
export const normalizeDeductionTypes = (raw) => {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const result = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const id = String(item.id || "").trim().toLowerCase();
    if (!TYPE_ID_RE.test(id) || seen.has(id)) continue;
    const builtIn = DEFAULT_DEDUCTION_TYPES.find((type) => type.id === id);
    const group = builtIn ? builtIn.group : DEDUCTION_GROUPS.includes(item.group) ? item.group : "other";
    const label = text(item.label).slice(0, 80) || builtIn?.label;
    if (!label) continue;
    seen.add(id);
    result.push({ id, label, group, active: item.active !== false, builtIn: Boolean(builtIn) });
    if (result.length >= MAX_DEDUCTION_TYPES) break;
  }
  for (const type of DEFAULT_DEDUCTION_TYPES) {
    if (!seen.has(type.id)) result.push({ ...type, active: true, builtIn: true });
  }
  return result;
};

export const normalizeMinimumNetPay = (value) => {
  if (value === undefined || value === null || value === "") return DEFAULT_MINIMUM_NET_PAY;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? money(Math.min(amount, 100000)) : DEFAULT_MINIMUM_NET_PAY;
};

/** Validation messages for an update of the deduction types (empty when valid). */
export const validateDeductionTypes = (raw) => {
  const errors = [];
  if (!Array.isArray(raw)) return ["Deduction types must be a list."];
  if (raw.length > MAX_DEDUCTION_TYPES) errors.push(`At most ${MAX_DEDUCTION_TYPES} deduction types.`);
  const ids = new Set();
  raw.forEach((item, index) => {
    const id = String(item?.id || "").trim().toLowerCase();
    if (!TYPE_ID_RE.test(id)) errors.push(`Deduction type ${index + 1} has an invalid id.`);
    else if (ids.has(id)) errors.push(`Deduction type id "${id}" is used twice.`);
    ids.add(id);
    if (!text(item?.label) && !BUILT_IN_IDS.has(id)) errors.push(`Deduction type ${index + 1} needs a name.`);
    if (text(item?.label).length > 80) errors.push(`Deduction type ${index + 1}: the name is too long (80 characters at most).`);
    if (item?.group !== undefined && !DEDUCTION_GROUPS.includes(item.group)) errors.push(`Deduction type ${index + 1}: group must be gsis, hdmf or other.`);
  });
  return errors;
};

export const validateMinimumNetPay = (value) => {
  const amount = Number(value);
  return value === "" || !Number.isFinite(amount) || amount < 0 || amount > 100000
    ? ["Minimum net take-home pay must be between 0 and 100,000."]
    : [];
};

/** "2026-11-16" → "2026-11". */
export const monthOf = (date) => String(date || "").slice(0, 7);

/** True when a standing deduction applies to the month of `periodStart`. */
export const isDeductionActive = (deduction, periodStart) => {
  const month = monthOf(periodStart);
  if (!MONTH_RE.test(month) || !deduction) return false;
  if (deduction.active === false) return false;
  const start = String(deduction.startMonth || "");
  const end = String(deduction.endMonth || "");
  if (!MONTH_RE.test(start) || start > month) return false;
  return !end || end >= month;
};

/**
 * Takes the standing deductions for one payslip.
 *  deductions:     the employee's standing deductions (plain objects)
 *  types:          normalized deduction types
 *  periodStart:    first day of the pay period
 *  share:          part of the month the payslip covers (1 or 0.5)
 *  netBeforeLoans: net pay after tax, contributions and other deductions
 *  minimumNetPay:  monthly floor (₱5,000); scaled by `share`
 *  overrides:      { [deductionId]: amount } set by the reviewer — taken as
 *                  entered, even below the floor (a warning is shown)
 * Returns { items, undeducted, total }.
 */
export const allocateStandingDeductions = ({
  deductions = [],
  types = DEFAULT_DEDUCTION_TYPES,
  periodStart,
  share = 1,
  netBeforeLoans = 0,
  minimumNetPay = DEFAULT_MINIMUM_NET_PAY,
  overrides = {}
}) => {
  const typeById = new Map(normalizeDeductionTypes(types).map((type) => [type.id, type]));
  const floor = money(normalizeMinimumNetPay(minimumNetPay) * share);
  const active = deductions
    .filter((deduction) => isDeductionActive(deduction, periodStart))
    .map((deduction) => {
      const type = typeById.get(deduction.typeId) || { id: deduction.typeId, label: deduction.typeLabel || "Other deduction", group: "other" };
      return {
        deductionId: Number(deduction.id),
        typeId: type.id,
        label: type.label,
        group: type.group,
        reference: deduction.reference || "",
        dateIncurred: String(deduction.dateIncurred || `${deduction.startMonth}-01`).slice(0, 10),
        amount: money(Number(deduction.monthlyAmount || 0) * share)
      };
    })
    .filter((item) => item.amount > 0 || overrides[item.deductionId] !== undefined)
    .sort((a, b) => deductionTier(a.group) - deductionTier(b.group)
      || a.dateIncurred.localeCompare(b.dateIncurred)
      || a.deductionId - b.deductionId);

  const items = [];
  const undeducted = [];
  let net = money(netBeforeLoans);
  for (const item of active) {
    const override = overrides[item.deductionId];
    if (override !== undefined) {
      const amount = money(Math.max(0, Number(override) || 0));
      if (amount > 0) {
        items.push({ ...item, amount, edited: true });
        net = money(net - amount);
      } else {
        undeducted.push({ ...item, reason: "Left out by the reviewer for this payslip." });
      }
      continue;
    }
    if (money(net - item.amount) >= floor) {
      items.push(item);
      net = money(net - item.amount);
    } else {
      undeducted.push({ ...item, reason: `Not deducted: net pay would fall below ${peso(floor)}.` });
    }
  }
  return { items, undeducted, total: money(items.reduce((sum, item) => sum + item.amount, 0)) };
};

/** Total of payslip deduction items (stored JSON or array). */
export const sumDeductionItems = (items) => {
  let list = items;
  if (typeof list === "string") {
    try { list = JSON.parse(list); } catch { list = []; }
  }
  return Array.isArray(list) ? money(list.reduce((sum, item) => sum + (Number(item?.amount) || 0), 0)) : 0;
};

/**
 * Cleans a standing deduction from the form. `types` are the normalized
 * deduction types. Returns { value, errors }.
 */
export const sanitizeStandingDeduction = (raw = {}, types = DEFAULT_DEDUCTION_TYPES) => {
  const errors = [];
  const typeId = String(raw.typeId || "").trim().toLowerCase();
  const type = normalizeDeductionTypes(types).find((item) => item.id === typeId);
  if (!type) errors.push("Choose a deduction type.");
  const monthlyAmount = Number(raw.monthlyAmount);
  if (raw.monthlyAmount === "" || raw.monthlyAmount === undefined || !Number.isFinite(monthlyAmount) || monthlyAmount <= 0 || monthlyAmount > 1000000) {
    errors.push("Monthly amount must be more than 0.");
  }
  const startMonth = String(raw.startMonth || "").trim();
  if (!MONTH_RE.test(startMonth)) errors.push("Start month must be a month (YYYY-MM).");
  const endMonth = raw.endMonth ? String(raw.endMonth).trim() : "";
  if (endMonth && !MONTH_RE.test(endMonth)) errors.push("End month must be a month (YYYY-MM).");
  if (endMonth && MONTH_RE.test(startMonth) && endMonth < startMonth) errors.push("End month cannot be before the start month.");
  const dateIncurred = raw.dateIncurred ? String(raw.dateIncurred).trim().slice(0, 10) : "";
  if (dateIncurred && !DATE_RE.test(dateIncurred)) errors.push("Date incurred must be a date.");
  return {
    errors,
    value: {
      typeId,
      monthlyAmount: money(monthlyAmount),
      startMonth,
      endMonth: endMonth || null,
      dateIncurred: dateIncurred || (MONTH_RE.test(startMonth) ? `${startMonth}-01` : null),
      reference: text(raw.reference).slice(0, 80) || null,
      remarks: text(raw.remarks).slice(0, 300) || null,
      active: raw.active !== false && raw.active !== "false"
    }
  };
};
