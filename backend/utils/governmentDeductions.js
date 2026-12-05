// Philippine government payroll deductions.
//
// Every rate, limit and default below is configurable by admin/HR in
// Settings → Government deductions (stored in AppSettings). The defaults are
// the rates in force for 2026:
//
//  GSIS        RA 8291 — personal share 9%, government share 12% of the monthly
//              basic salary, no ceiling. Regular (plantilla) employees only.
//  PhilHealth  RA 11223 / PhilHealth Advisory 2025-0002 — 5% premium on the
//              monthly basic salary (floor ₱10,000, ceiling ₱100,000) split
//              2.5% employee / 2.5% employer. Absences, tardiness, undertime
//              and LWOP deductions are not taken off the premium base.
//  Pag-IBIG    HDMF Circular 460 — employee 2% (1% when pay ≤ ₱1,500),
//              employer 2%, on a Maximum Fund Salary of ₱10,000.
//  SSS         SSS Circular 2024-006 — 15% of the Monthly Salary Credit
//              (₱5,000–₱35,000 in ₱500 steps); for COS/JO this is the
//              self-employed / voluntary rate paid in full by the worker.
//  Income tax  TRAIN (RA 10963) withholding table effective 2023 onwards.
//              Employee GSIS/PhilHealth/Pag-IBIG shares and PERA/RATA are
//              excluded from taxable compensation.
//  COS / JO    CSC-COA-DBM JC No. 1 s.2017 & s.2025: not government service,
//              no GSIS/PERA. AO 43 (2026): SSS/PhilHealth/Pag-IBIG may be
//              deducted only with the worker's written consent. Tax follows
//              RMC 51-2018 (EWT + percentage tax unless a sworn declaration
//              is on file).

export const CONTRIBUTION_MODES = ["mandatory", "voluntary", "none"];
export const TAX_MODES = ["compensation", "ewt_pt", "pt_only", "none"];
export const EWT_RATES = [0.01, 0.02, 0.05, 0.1, 0.15];

// Rates are stored as percentages (9 = 9%) so they read naturally in the UI.
export const DEFAULT_DEDUCTION_SETTINGS = Object.freeze({
  gsis: { enabled: true, employeeRate: 9, employerRate: 12 },
  philhealth: { enabled: true, employeeRate: 2.5, employerRate: 2.5, floor: 10000, ceiling: 100000 },
  pagibig: { enabled: true, employeeRate: 2, employeeRateLow: 1, lowThreshold: 1500, employerRate: 2, maxFundSalary: 10000 },
  sss: {
    enabled: true,
    employeeRate: 5,
    employerRate: 10,
    minMsc: 5000,
    maxMsc: 35000,
    mscStep: 500,
    ecThreshold: 15000,
    ecLow: 10,
    ecHigh: 30
  },
  tax: {
    enabled: true,
    // BIR monthly withholding table (TRAIN, 2023 onwards): tax = base + rate% × (taxable − over)
    brackets: [
      { over: 20833, base: 0, rate: 15 },
      { over: 33333, base: 1875, rate: 20 },
      { over: 66667, base: 8541.8, rate: 25 },
      { over: 166667, base: 33541.8, rate: 30 },
      { over: 666667, base: 183541.8, rate: 35 }
    ],
    percentageTaxRate: 3
  },
  regularDefaults: { allowanceTaxable: false },
  cosJoDefaults: { contributionMode: "none", taxMode: "ewt_pt", ewtRate: 10 },
  prorateJobOrder: true
});

const clone = (value) => JSON.parse(JSON.stringify(value));
const money = (value) => Math.round((Number(value) || 0) * 100) / 100;
const positive = (value) => Math.max(0, Number(value) || 0);
const pct = (value) => positive(value) / 100;

// ---------------------------------------------------------------------------
// Settings validation
// ---------------------------------------------------------------------------

const readNumber = (input, fallback) => {
  if (input === undefined || input === null || input === "") return fallback;
  const n = Number(input);
  return Number.isFinite(n) ? n : NaN;
};

/**
 * Merges `raw` over the defaults and validates it.
 * Returns { value } or { error } (first problem found).
 */
export const validateDeductionSettings = (raw) => {
  const input = raw && typeof raw === "object" ? raw : {};
  const d = DEFAULT_DEDUCTION_SETTINGS;
  const out = clone(d);
  const errors = [];

  const rate = (section, key, label, max = 100) => {
    const value = readNumber(input?.[section]?.[key], d[section][key]);
    if (!Number.isFinite(value) || value < 0 || value > max) errors.push(`${label} must be between 0 and ${max}%.`);
    else out[section][key] = Number(value.toFixed(4));
  };
  const amount = (section, key, label) => {
    const value = readNumber(input?.[section]?.[key], d[section][key]);
    if (!Number.isFinite(value) || value < 0 || value > 100000000) errors.push(`${label} must be a positive amount.`);
    else out[section][key] = money(value);
  };
  const flag = (section) => {
    if (input?.[section]?.enabled !== undefined) out[section].enabled = Boolean(input[section].enabled);
  };

  flag("gsis");
  rate("gsis", "employeeRate", "GSIS personal share");
  rate("gsis", "employerRate", "GSIS government share");

  flag("philhealth");
  rate("philhealth", "employeeRate", "PhilHealth employee share");
  rate("philhealth", "employerRate", "PhilHealth employer share");
  amount("philhealth", "floor", "PhilHealth salary floor");
  amount("philhealth", "ceiling", "PhilHealth salary ceiling");
  if (out.philhealth.floor > out.philhealth.ceiling) errors.push("PhilHealth salary floor cannot be higher than the ceiling.");

  flag("pagibig");
  rate("pagibig", "employeeRate", "Pag-IBIG employee share");
  rate("pagibig", "employeeRateLow", "Pag-IBIG employee share (low income)");
  rate("pagibig", "employerRate", "Pag-IBIG employer share");
  amount("pagibig", "lowThreshold", "Pag-IBIG low-income threshold");
  amount("pagibig", "maxFundSalary", "Pag-IBIG maximum fund salary");

  flag("sss");
  rate("sss", "employeeRate", "SSS employee share");
  rate("sss", "employerRate", "SSS employer share");
  amount("sss", "minMsc", "SSS minimum salary credit");
  amount("sss", "maxMsc", "SSS maximum salary credit");
  amount("sss", "mscStep", "SSS salary credit step");
  amount("sss", "ecThreshold", "SSS EC threshold");
  amount("sss", "ecLow", "SSS EC (below threshold)");
  amount("sss", "ecHigh", "SSS EC (threshold and above)");
  if (out.sss.minMsc > out.sss.maxMsc) errors.push("SSS minimum salary credit cannot be higher than the maximum.");
  if (out.sss.mscStep <= 0) errors.push("SSS salary credit step must be greater than 0.");

  flag("tax");
  rate("tax", "percentageTaxRate", "Percentage tax");
  if (input?.tax?.brackets !== undefined) {
    if (!Array.isArray(input.tax.brackets) || input.tax.brackets.length === 0 || input.tax.brackets.length > 10) {
      errors.push("The tax table needs between 1 and 10 brackets.");
    } else {
      const brackets = input.tax.brackets.map((row) => ({
        over: readNumber(row?.over, NaN),
        base: readNumber(row?.base, NaN),
        rate: readNumber(row?.rate, NaN)
      }));
      const bad = brackets.findIndex((row) => [row.over, row.base, row.rate].some((n) => !Number.isFinite(n) || n < 0) || row.rate > 100);
      if (bad >= 0) {
        errors.push(`Tax bracket ${bad + 1} needs a valid "over", base tax and rate (0–100%).`);
      } else {
        brackets.sort((a, b) => a.over - b.over);
        if (brackets.some((row, index) => index > 0 && row.over === brackets[index - 1].over)) {
          errors.push("Tax brackets cannot share the same starting amount.");
        } else {
          out.tax.brackets = brackets.map((row) => ({ over: money(row.over), base: money(row.base), rate: Number(row.rate.toFixed(4)) }));
        }
      }
    }
  }

  if (input?.regularDefaults?.allowanceTaxable !== undefined) {
    out.regularDefaults.allowanceTaxable = Boolean(input.regularDefaults.allowanceTaxable);
  }
  const cos = input?.cosJoDefaults || {};
  if (cos.contributionMode !== undefined) {
    if (["voluntary", "none"].includes(cos.contributionMode)) out.cosJoDefaults.contributionMode = cos.contributionMode;
    else errors.push("COS/JO contribution default must be \"voluntary\" or \"none\".");
  }
  if (cos.taxMode !== undefined) {
    if (["ewt_pt", "pt_only", "none"].includes(cos.taxMode)) out.cosJoDefaults.taxMode = cos.taxMode;
    else errors.push("COS/JO tax default must be ewt_pt, pt_only or none.");
  }
  if (cos.ewtRate !== undefined) {
    const value = Number(cos.ewtRate);
    if (EWT_RATES.includes(value / 100)) out.cosJoDefaults.ewtRate = value;
    else errors.push("COS/JO EWT rate must be 1, 2, 5, 10 or 15%.");
  }
  if (input.prorateJobOrder !== undefined) out.prorateJobOrder = Boolean(input.prorateJobOrder);

  return errors.length ? { error: errors[0], errors } : { value: out };
};

/** Like validateDeductionSettings but never fails: invalid parts fall back to defaults. */
export const normalizeDeductionSettings = (raw) => {
  if (!raw || typeof raw !== "object") return clone(DEFAULT_DEDUCTION_SETTINGS);
  const { value } = validateDeductionSettings(raw);
  if (value) return value;
  // Keep every section that validates on its own.
  const merged = clone(DEFAULT_DEDUCTION_SETTINGS);
  for (const key of Object.keys(merged)) {
    const single = validateDeductionSettings({ [key]: raw[key] });
    if (single.value) merged[key] = single.value[key];
  }
  return merged;
};

const settingsOrDefault = (settings) => settings || DEFAULT_DEDUCTION_SETTINGS;

// ---------------------------------------------------------------------------
// Contribution tables
// ---------------------------------------------------------------------------

export const gsisContribution = (monthlyBasicSalary, settings) => {
  const cfg = settingsOrDefault(settings).gsis;
  const base = positive(monthlyBasicSalary);
  return {
    base: money(base),
    employee: money(base * pct(cfg.employeeRate)),
    employer: money(base * pct(cfg.employerRate))
  };
};

export const philhealthContribution = (monthlyBasicSalary, { selfPaid = false } = {}, settings) => {
  const cfg = settingsOrDefault(settings).philhealth;
  const base = Math.min(cfg.ceiling, Math.max(cfg.floor, positive(monthlyBasicSalary)));
  const employee = money(base * pct(cfg.employeeRate));
  const employer = money(base * pct(cfg.employerRate));
  if (selfPaid) return { base, employee: money(employee + employer), employer: 0 };
  return { base, employee, employer };
};

export const pagibigContribution = (monthlyCompensation, { selfPaid = false } = {}, settings) => {
  const cfg = settingsOrDefault(settings).pagibig;
  const pay = positive(monthlyCompensation);
  const base = Math.min(cfg.maxFundSalary, pay);
  const employeeShare = money(base * pct(pay <= cfg.lowThreshold ? cfg.employeeRateLow : cfg.employeeRate));
  const employerShare = money(base * pct(cfg.employerRate));
  if (selfPaid) return { base, employee: money(employeeShare + employerShare), employer: 0 };
  return { base, employee: employeeShare, employer: employerShare };
};

export const sssMonthlySalaryCredit = (monthlyCompensation, settings) => {
  const { minMsc, maxMsc, mscStep } = settingsOrDefault(settings).sss;
  const pay = positive(monthlyCompensation);
  // Each bracket spans MSC − ½ step up to MSC + ½ step − ₱0.01.
  const msc = Math.floor((pay + mscStep / 2) / mscStep) * mscStep;
  return Math.min(maxMsc, Math.max(minMsc, msc));
};

export const sssContribution = (monthlyCompensation, { selfPaid = false } = {}, settings) => {
  const cfg = settingsOrDefault(settings).sss;
  const msc = sssMonthlySalaryCredit(monthlyCompensation, settings);
  const employee = money(msc * pct(cfg.employeeRate));
  const employer = money(msc * pct(cfg.employerRate));
  if (selfPaid) return { base: msc, employee: money(employee + employer), employer: 0, ec: 0 };
  return { base: msc, employee, employer, ec: msc < cfg.ecThreshold ? cfg.ecLow : cfg.ecHigh };
};

export const monthlyWithholdingTax = (taxableCompensation, settings) => {
  const brackets = settingsOrDefault(settings).tax.brackets;
  const taxable = positive(taxableCompensation);
  const bracket = [...brackets].sort((a, b) => b.over - a.over).find((row) => taxable > row.over);
  return bracket ? money(bracket.base + (taxable - bracket.over) * pct(bracket.rate)) : 0;
};

// Share of a calendar month covered by a pay period (1–15 Nov → 15/30).
// Halves of a month always add up to exactly 1, so semi-monthly payrolls
// remit one full month of contributions.
export const payPeriodMonthFraction = (start, end) => {
  const parse = (value) => {
    const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
  };
  const from = parse(start);
  const to = parse(end);
  if (from === null || to === null || to < from) return 1;
  const startDate = new Date(from);
  const daysInMonth = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + 1, 0)).getUTCDate();
  const days = Math.round((to - from) / 86400000) + 1;
  return Math.min(1, days / daysInMonth);
};

// ---------------------------------------------------------------------------
// Per-employee options
// ---------------------------------------------------------------------------

export const defaultDeductionOptions = (employeeCategory, settings) => {
  const cfg = settingsOrDefault(settings);
  return employeeCategory === "regular"
    ? { contributionMode: "mandatory", taxMode: "compensation", ewtRate: cfg.cosJoDefaults.ewtRate / 100, allowanceTaxable: cfg.regularDefaults.allowanceTaxable }
    : { contributionMode: cfg.cosJoDefaults.contributionMode, taxMode: cfg.cosJoDefaults.taxMode, ewtRate: cfg.cosJoDefaults.ewtRate / 100, allowanceTaxable: true };
};

const parseOptions = (raw) => {
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

export const normalizeDeductionOptions = (raw, employeeCategory = "regular", settings) => {
  const defaults = defaultDeductionOptions(employeeCategory, settings);
  const input = parseOptions(raw);
  const isRegular = employeeCategory === "regular";

  // Regular employees are always under compulsory GSIS/PhilHealth/Pag-IBIG
  // and compensation withholding; COS/JO can never be "mandatory".
  const contributionMode = isRegular
    ? "mandatory"
    : ["voluntary", "none"].includes(input.contributionMode) ? input.contributionMode : defaults.contributionMode;
  const taxMode = isRegular
    ? (["compensation", "none"].includes(input.taxMode) ? input.taxMode : defaults.taxMode)
    : (["ewt_pt", "pt_only", "none"].includes(input.taxMode) ? input.taxMode : defaults.taxMode);
  const ewtRateRaw = Number(input.ewtRate);
  const ewtRate = EWT_RATES.includes(ewtRateRaw) ? ewtRateRaw : defaults.ewtRate;
  const allowanceTaxable = input.allowanceTaxable === undefined ? defaults.allowanceTaxable : Boolean(input.allowanceTaxable);

  return { contributionMode, taxMode, ewtRate, allowanceTaxable };
};

// ---------------------------------------------------------------------------
// Main computation
// ---------------------------------------------------------------------------

/**
 * @param {object} input
 * @param {"regular"|"cos"|"job_order"} input.employeeCategory
 * @param {number} input.monthlyRate     scheduled monthly basic (SG amount, or daily × 22 for JO)
 * @param {number} input.basicEarned     basic pay actually earned in the period
 * @param {number} input.allowance       allowances (PERA/RATA for regular staff)
 * @param {object} input.options         see normalizeDeductionOptions
 * @param {number} input.periodFraction  share of the month the payroll covers
 *                                       (contributions are monthly amounts)
 * @param {object} input.settings        configured rates (DEFAULT_DEDUCTION_SETTINGS shape)
 */
export const computeGovernmentDeductions = ({ employeeCategory, monthlyRate, basicEarned, allowance = 0, options, periodFraction = 1, settings }) => {
  const cfg = settingsOrDefault(settings);
  const opts = normalizeDeductionOptions(options, employeeCategory, cfg);
  const fraction = Number.isFinite(Number(periodFraction)) ? Math.min(1, Math.max(0, Number(periodFraction))) : 1;
  const monthly = positive(monthlyRate);
  const earned = positive(basicEarned);
  const extra = positive(allowance);

  const result = {
    options: opts,
    gsis: { base: 0, employee: 0, employer: 0 },
    sss: { base: 0, employee: 0, employer: 0, ec: 0 },
    philhealth: { base: 0, employee: 0, employer: 0 },
    pagibig: { base: 0, employee: 0, employer: 0 },
    tax: { mode: opts.taxMode, taxableIncome: 0, withholding: 0, ewt: 0, ewtRate: 0, percentageTax: 0, percentageTaxRate: 0, total: 0 },
    nonTaxableAllowance: 0,
    employeeTotal: 0,
    employerTotal: 0
  };

  if (opts.contributionMode === "mandatory") {
    // GSIS follows the basic salary actually paid (LWOP lowers it);
    // PhilHealth ignores absence deductions; Pag-IBIG uses monthly pay.
    if (cfg.gsis.enabled) result.gsis = gsisContribution(earned, cfg);
    if (cfg.philhealth.enabled) result.philhealth = philhealthContribution(monthly, {}, cfg);
    if (cfg.pagibig.enabled) result.pagibig = pagibigContribution(earned, {}, cfg);
  } else if (opts.contributionMode === "voluntary" && monthly > 0) {
    if (cfg.sss.enabled) result.sss = sssContribution(monthly, { selfPaid: true }, cfg);
    if (cfg.philhealth.enabled) result.philhealth = philhealthContribution(monthly, { selfPaid: true }, cfg);
    if (cfg.pagibig.enabled) result.pagibig = pagibigContribution(monthly, { selfPaid: true }, cfg);
  }

  if (fraction < 1) {
    for (const key of ["gsis", "sss", "philhealth", "pagibig"]) {
      const row = result[key];
      for (const share of ["employee", "employer", "ec"]) {
        if (row[share]) row[share] = money(row[share] * fraction);
      }
    }
  }
  result.periodFraction = Number(fraction.toFixed(4));

  const contributions = result.gsis.employee + result.sss.employee + result.philhealth.employee + result.pagibig.employee;
  const taxMode = cfg.tax.enabled ? opts.taxMode : "none";
  result.tax.mode = taxMode;

  if (taxMode === "compensation") {
    result.nonTaxableAllowance = opts.allowanceTaxable ? 0 : money(extra);
    const taxable = money(Math.max(0, earned + (opts.allowanceTaxable ? extra : 0) - contributions));
    result.tax.taxableIncome = taxable;
    result.tax.withholding = monthlyWithholdingTax(taxable, cfg);
  } else if (taxMode === "ewt_pt" || taxMode === "pt_only") {
    const incomePayment = money(earned + (opts.allowanceTaxable ? extra : 0));
    result.nonTaxableAllowance = opts.allowanceTaxable ? 0 : money(extra);
    result.tax.taxableIncome = incomePayment;
    result.tax.percentageTaxRate = cfg.tax.percentageTaxRate;
    result.tax.percentageTax = money(incomePayment * pct(cfg.tax.percentageTaxRate));
    if (taxMode === "ewt_pt") {
      result.tax.ewtRate = opts.ewtRate;
      result.tax.ewt = money(incomePayment * opts.ewtRate);
    }
  }

  result.tax.total = money(result.tax.withholding + result.tax.ewt + result.tax.percentageTax);
  result.employeeTotal = money(contributions + result.tax.total);
  result.employerTotal = money(
    result.gsis.employer + result.sss.employer + result.sss.ec + result.philhealth.employer + result.pagibig.employer
  );

  return result;
};

/**
 * Splits a full-month deduction breakdown into a share of the month, e.g.
 * 0.5 for one half of a semi-monthly payroll. Employee and employer
 * contributions and every tax component are scaled evenly; bases stay
 * monthly for reference.
 */
export const scaleDeductionBreakdown = (breakdown, factor) => {
  if (!breakdown) return breakdown;
  const share = Number.isFinite(Number(factor)) ? Math.min(1, Math.max(0, Number(factor))) : 1;
  const result = JSON.parse(JSON.stringify(breakdown));
  for (const key of ["gsis", "sss", "philhealth", "pagibig"]) {
    const row = result[key] || {};
    for (const part of ["employee", "employer", "ec"]) {
      if (row[part]) row[part] = money(row[part] * share);
    }
    result[key] = row;
  }
  const tax = result.tax || {};
  for (const part of ["taxableIncome", "withholding", "ewt", "percentageTax"]) {
    tax[part] = money((tax[part] || 0) * share);
  }
  tax.total = money(tax.withholding + tax.ewt + tax.percentageTax);
  result.tax = tax;
  result.nonTaxableAllowance = money((result.nonTaxableAllowance || 0) * share);
  const contributions = result.gsis.employee + result.sss.employee + result.philhealth.employee + result.pagibig.employee;
  result.employeeTotal = money(contributions + tax.total);
  result.employerTotal = money(
    result.gsis.employer + result.sss.employer + (result.sss.ec || 0) + result.philhealth.employer + result.pagibig.employer
  );
  result.periodFraction = Number(share.toFixed(4));
  result.splitFromMonthly = true;
  return result;
};
