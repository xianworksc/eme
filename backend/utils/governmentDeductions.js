// Philippine government payroll deductions (rates in force for 2026).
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

export const RATES = Object.freeze({
  gsis: { employee: 0.09, employer: 0.12 },
  philhealth: { rate: 0.05, floor: 10000, ceiling: 100000 },
  pagibig: { employee: 0.02, employeeLow: 0.01, employer: 0.02, lowThreshold: 1500, maxFundSalary: 10000 },
  sss: { employee: 0.05, employer: 0.10, total: 0.15, minMsc: 5000, maxMsc: 35000, step: 500 },
  percentageTax: 0.03
});

export const CONTRIBUTION_MODES = ["mandatory", "voluntary", "none"];
export const TAX_MODES = ["compensation", "ewt_pt", "pt_only", "none"];
export const EWT_RATES = [0.01, 0.02, 0.05, 0.1, 0.15];

const money = (value) => Math.round((Number(value) || 0) * 100) / 100;
const positive = (value) => Math.max(0, Number(value) || 0);

// ---------------------------------------------------------------------------
// Contribution tables
// ---------------------------------------------------------------------------

export const gsisContribution = (monthlyBasicSalary) => {
  const base = positive(monthlyBasicSalary);
  return {
    base: money(base),
    employee: money(base * RATES.gsis.employee),
    employer: money(base * RATES.gsis.employer)
  };
};

export const philhealthContribution = (monthlyBasicSalary, { selfPaid = false } = {}) => {
  const { rate, floor, ceiling } = RATES.philhealth;
  const base = Math.min(ceiling, Math.max(floor, positive(monthlyBasicSalary)));
  const total = money(base * rate);
  if (selfPaid) return { base, employee: total, employer: 0 };
  const employee = money(total / 2);
  return { base, employee, employer: money(total - employee) };
};

export const pagibigContribution = (monthlyCompensation, { selfPaid = false } = {}) => {
  const { employee, employeeLow, employer, lowThreshold, maxFundSalary } = RATES.pagibig;
  const pay = positive(monthlyCompensation);
  const base = Math.min(maxFundSalary, pay);
  const employeeShare = money(base * (pay <= lowThreshold ? employeeLow : employee));
  const employerShare = money(base * employer);
  if (selfPaid) return { base, employee: money(employeeShare + employerShare), employer: 0 };
  return { base, employee: employeeShare, employer: employerShare };
};

export const sssMonthlySalaryCredit = (monthlyCompensation) => {
  const { minMsc, maxMsc, step } = RATES.sss;
  const pay = positive(monthlyCompensation);
  // Each bracket spans MSC − 250 up to MSC + 249.99.
  const msc = Math.floor((pay + step / 2) / step) * step;
  return Math.min(maxMsc, Math.max(minMsc, msc));
};

export const sssContribution = (monthlyCompensation, { selfPaid = false } = {}) => {
  const msc = sssMonthlySalaryCredit(monthlyCompensation);
  if (selfPaid) return { base: msc, employee: money(msc * RATES.sss.total), employer: 0, ec: 0 };
  const ec = msc < 15000 ? 10 : 30;
  return {
    base: msc,
    employee: money(msc * RATES.sss.employee),
    employer: money(msc * RATES.sss.employer),
    ec
  };
};

// BIR monthly withholding tax table (TRAIN, 2023 onwards).
const MONTHLY_TAX_TABLE = [
  { over: 666667, base: 183541.8, rate: 0.35 },
  { over: 166667, base: 33541.8, rate: 0.3 },
  { over: 66667, base: 8541.8, rate: 0.25 },
  { over: 33333, base: 1875, rate: 0.2 },
  { over: 20833, base: 0, rate: 0.15 }
];

export const monthlyWithholdingTax = (taxableCompensation) => {
  const taxable = positive(taxableCompensation);
  const bracket = MONTHLY_TAX_TABLE.find((row) => taxable > row.over);
  return bracket ? money(bracket.base + (taxable - bracket.over) * bracket.rate) : 0;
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

export const defaultDeductionOptions = (employeeCategory) => (
  employeeCategory === "regular"
    ? { contributionMode: "mandatory", taxMode: "compensation", ewtRate: 0.1, allowanceTaxable: false }
    : { contributionMode: "none", taxMode: "ewt_pt", ewtRate: 0.1, allowanceTaxable: true }
);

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

export const normalizeDeductionOptions = (raw, employeeCategory = "regular") => {
  const defaults = defaultDeductionOptions(employeeCategory);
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
 */
export const computeGovernmentDeductions = ({ employeeCategory, monthlyRate, basicEarned, allowance = 0, options, periodFraction = 1 }) => {
  const opts = normalizeDeductionOptions(options, employeeCategory);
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
    tax: { mode: opts.taxMode, taxableIncome: 0, withholding: 0, ewt: 0, ewtRate: 0, percentageTax: 0, total: 0 },
    nonTaxableAllowance: 0,
    employeeTotal: 0,
    employerTotal: 0
  };

  if (opts.contributionMode === "mandatory") {
    // GSIS follows the basic salary actually paid (LWOP lowers it);
    // PhilHealth ignores absence deductions; Pag-IBIG uses monthly pay.
    result.gsis = gsisContribution(earned);
    result.philhealth = philhealthContribution(monthly);
    result.pagibig = pagibigContribution(earned);
  } else if (opts.contributionMode === "voluntary" && monthly > 0) {
    result.sss = sssContribution(monthly, { selfPaid: true });
    result.philhealth = philhealthContribution(monthly, { selfPaid: true });
    result.pagibig = pagibigContribution(monthly, { selfPaid: true });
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

  if (opts.taxMode === "compensation") {
    result.nonTaxableAllowance = opts.allowanceTaxable ? 0 : money(extra);
    const taxable = money(Math.max(0, earned + (opts.allowanceTaxable ? extra : 0) - contributions));
    result.tax.taxableIncome = taxable;
    result.tax.withholding = monthlyWithholdingTax(taxable);
  } else if (opts.taxMode === "ewt_pt" || opts.taxMode === "pt_only") {
    const incomePayment = money(earned + (opts.allowanceTaxable ? extra : 0));
    result.nonTaxableAllowance = opts.allowanceTaxable ? 0 : money(extra);
    result.tax.taxableIncome = incomePayment;
    result.tax.percentageTax = money(incomePayment * RATES.percentageTax);
    if (opts.taxMode === "ewt_pt") {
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
