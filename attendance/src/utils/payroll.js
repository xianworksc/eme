import { getAuthToken } from "./authSession";
import { DEFAULT_DEDUCTION_TYPES, jsonList } from "./deductionTypes";

// Payroll helpers shared by the batch payroll page and the employee
// "My Payslips" page. The pay period is a whole month by default (half 0);
// half 1 / 2 are the 1st–15th and 16th–last day for semi-monthly offices.

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const MONTH_OPTIONS = MONTHS.map((label, index) => ({ value: index + 1, label }));

const pad = (value) => String(value).padStart(2, "0");

export const payPeriod = (year, month, half = 0) => {
  const h = Number(half) || 0;
  const last = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  const start = `${year}-${pad(month)}-${h === 2 ? "16" : "01"}`;
  const end = `${year}-${pad(month)}-${h === 1 ? "15" : pad(last)}`;
  return {
    year: Number(year),
    month: Number(month),
    half: h,
    start,
    end,
    monthly: h === 0,
    label: formatPeriod(start, end)
  };
};

export const semiMonthlyPeriod = (year, month, half) => payPeriod(year, month, Number(half) === 1 ? 1 : 2);

/** The pay period to prepare by default: the whole current month. */
export const defaultBatchPeriod = (date = new Date()) => ({
  year: date.getFullYear(),
  month: date.getMonth() + 1,
  half: 0
});

export const formatPeriod = (start, end) => {
  const a = String(start || "").slice(0, 10).split("-");
  const b = String(end || "").slice(0, 10).split("-");
  if (a.length !== 3 || b.length !== 3) return `${start || ""} – ${end || ""}`;
  const month = MONTHS[Number(a[1]) - 1]?.slice(0, 3);
  if (a[0] === b[0] && a[1] === b[1]) return `${month} ${Number(a[2])}–${Number(b[2])}, ${a[0]}`;
  return `${month} ${Number(a[2])}, ${a[0]} – ${MONTHS[Number(b[1]) - 1]?.slice(0, 3)} ${Number(b[2])}, ${b[0]}`;
};

export const formatMoney = (value) => `₱${Number(value || 0).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const CATEGORY_LABELS = { regular: "Regular", cos: "COS", job_order: "Job Order" };

const request = async (API, path, { method = "GET", body } = {}) => {
  const res = await fetch(`${API || ""}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${getAuthToken()}`
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.message || data.error || "Request failed.");
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return data;
};

export const previewPayrollBatch = (API, body) => request(API, "/api/payroll/batch/preview", { method: "POST", body });
export const createPayrollBatch = (API, body) => request(API, "/api/payroll/batch", { method: "POST", body });
export const fetchPayrollBatchRecords = (API, { start, end, campus }) => {
  const params = new URLSearchParams({ payPeriodStart: start, payPeriodEnd: end });
  if (campus) params.set("campus", campus);
  return request(API, `/api/payroll/batch/records?${params}`);
};
export const releasePayslips = (API, recordIds) => request(API, "/api/payroll/batch/release", { method: "POST", body: { recordIds } });
export const discardPayslipDrafts = (API, recordIds) => request(API, "/api/payroll/batch/discard", { method: "POST", body: { recordIds } });
export const fetchMyPayslips = (API) => request(API, "/api/payroll/my-payslips");

// Standing deductions (loans etc.) per employee.
export const fetchDeductionEmployees = (API, { campus, month } = {}) => {
  const params = new URLSearchParams();
  if (campus) params.set("campus", campus);
  if (month) params.set("month", month);
  return request(API, `/api/payroll/deductions/employees?${params}`);
};
export const fetchEmployeeDeductions = (API, employeeBiometricId) => request(API, `/api/payroll/deductions?${new URLSearchParams({ employeeBiometricId })}`);
export const createEmployeeDeduction = (API, body) => request(API, "/api/payroll/deductions", { method: "POST", body });
export const updateEmployeeDeduction = (API, id, body) => request(API, `/api/payroll/deductions/${id}`, { method: "PUT", body });
export const deleteEmployeeDeduction = (API, id) => request(API, `/api/payroll/deductions/${id}`, { method: "DELETE" });
export const fetchMyPayslip = (API, id) => request(API, `/api/payroll/my-payslips/${id}`);

/**
 * Only the fields the reviewer actually changed are sent back as overrides,
 * so everything else keeps following attendance and the salary schedule.
 */
export const changedOverrides = (edits = {}, suggested = {}) => Object.entries(edits).reduce((result, [key, value]) => {
  if (value === undefined || value === null || value === "") return result;
  if (key === "remarks") {
    if (String(value).trim()) result.remarks = String(value).trim();
    return result;
  }
  if (key === "autoGovernmentDeductions") {
    if (Boolean(value) !== Boolean(suggested.autoGovernmentDeductions)) result.autoGovernmentDeductions = Boolean(value);
    return result;
  }
  const number = Number(value);
  if (!Number.isFinite(number)) {
    result[key] = value;
    return result;
  }
  if (Math.abs(number - Number(suggested[key] || 0)) > 0.0001) result[key] = number;
  return result;
}, {});

const MONTH_NAMES = MONTHS;
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const num = (value) => Number(value || 0);

/** "33,947.00", or "-" for zero (as on the printed payslip). */
export const formatPayslipAmount = (value) => {
  const amount = round2(value);
  if (!amount) return "-";
  return amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

/** "November 1-30, 2026" (or a cross-month range). */
export const formatPayslipPeriod = (start, end) => {
  const a = String(start || "").slice(0, 10).split("-");
  const b = String(end || "").slice(0, 10).split("-");
  if (a.length !== 3 || b.length !== 3) return formatPeriod(start, end);
  const monthA = MONTH_NAMES[Number(a[1]) - 1];
  if (a[0] === b[0] && a[1] === b[1]) return `${monthA} ${Number(a[2])}-${Number(b[2])}, ${a[0]}`;
  return `${monthA} ${Number(a[2])}, ${a[0]} - ${MONTH_NAMES[Number(b[1]) - 1]} ${Number(b[2])}, ${b[0]}`;
};

/** Month key ("2026-11") of a payslip, used to combine the two halves. */
export const payslipMonthKey = (payslip) => String(payslip?.payPeriodStart || "").slice(0, 7);

export const formatMonthKey = (key) => {
  const [year, month] = String(key || "").split("-");
  return MONTH_NAMES[Number(month) - 1] ? `${MONTH_NAMES[Number(month) - 1]} ${year}` : key;
};

const isFirstHalf = (record) => Number(String(record.payPeriodStart || "").slice(8, 10)) <= 15;

// Pay before absences/LWOP: the payslip shows the full basic salary and the
// LWOP/undertime amount as a deduction, like the printed payroll.
const fullBasicOf = (record) => {
  const basic = num(record.basicSalary);
  if (record.employeeCategory === "job_order" || !(num(record.salaryGradeAmount) > 0)) return basic;
  const share = record.payFrequency === "semi_monthly" ? 0.5 : 1;
  return Math.max(basic, round2(num(record.salaryGradeAmount) * share));
};

// Payslips made before PERA had its own field kept it in `allowance`
// (shown then as "PERA / allowance" for regular staff).
const peraOf = (record) => {
  if (record.pera !== null && record.pera !== undefined) return num(record.pera);
  return record.employeeCategory === "regular" ? num(record.allowance) : 0;
};
const otherAllowanceOf = (record) => {
  if (record.pera !== null && record.pera !== undefined) return num(record.allowance);
  return record.employeeCategory === "regular" ? 0 : num(record.allowance);
};

/**
 * Combines the payslips of one month (the 1st–15th and 16th–end halves, or
 * a single monthly payslip) into the printed payslip layout: compensations,
 * deductions, totals and the First/Second Half net pay.
 *
 * `deductionTypes` are the loan lines from the payslip settings. Each loan
 * taken (record.deductionItems) is printed on its line; the rest of
 * otherDeduction is the one-time "Other Deductions / Loans" amount, and
 * loans that could not be taken (record.undeductedItems) are returned as
 * `undeducted`.
 */
export const buildPayslipDocument = (payslips = [], { deductionTypes = DEFAULT_DEDUCTION_TYPES } = {}) => {
  const records = [...payslips].filter(Boolean).sort((a, b) => String(a.payPeriodStart).localeCompare(String(b.payPeriodStart)));
  const sum = (pick) => round2(records.reduce((total, record) => total + pick(record), 0));
  const fullBasic = sum(fullBasicOf);
  const lwop = sum((record) => Math.max(0, fullBasicOf(record) - num(record.basicSalary)));
  const overtime = sum((record) => num(record.overtimePay));
  const taxModes = records.map((record) => record.deductionBreakdown?.tax?.mode).filter(Boolean);
  const taxLabel = taxModes.includes("ewt_pt") ? "Withholding Tax (EWT + Percentage Tax)"
    : taxModes.includes("pt_only") ? "Percentage Tax" : "Withholding Tax";

  const compensations = [
    { label: "Basic Salary", amount: fullBasic },
    { label: "PERA", amount: sum(peraOf) },
    { label: "Subsistence & Laundry Allowance", amount: sum(otherAllowanceOf) },
    { label: "Adjustment/PVP", amount: 0 },
    ...(overtime > 0 ? [{ label: "Overtime Pay", amount: overtime }] : [])
  ];

  const line = (label, amount = 0, indent = false) => ({ label, amount: round2(amount), indent });
  const heading = (label) => ({ label, heading: true });
  // Loans taken, by deduction type (types no longer in the settings keep
  // the label saved on the payslip).
  const types = (Array.isArray(deductionTypes) && deductionTypes.length ? deductionTypes : DEFAULT_DEDUCTION_TYPES).map((type) => ({ ...type }));
  const loanByType = new Map();
  for (const record of records) {
    for (const item of jsonList(record.deductionItems)) {
      const typeId = item.typeId || "other";
      loanByType.set(typeId, round2((loanByType.get(typeId) || 0) + num(item.amount)));
      if (!types.some((type) => type.id === typeId)) types.push({ id: typeId, label: item.label || "Other deduction", group: item.group || "other", active: true });
    }
  }
  const itemsOf = (record) => jsonList(record.deductionItems).reduce((total, item) => total + num(item.amount), 0);
  const oneTimeOther = sum((record) => Math.max(0, num(record.otherDeduction) - itemsOf(record)));
  // Hidden types are left out unless this payslip has an amount for them.
  const loanLines = (group, indent) => types
    .filter((type) => type.group === group && (type.active !== false || loanByType.get(type.id)))
    .map((type) => line(type.label, loanByType.get(type.id) || 0, indent));

  const deductions = [
    line(taxLabel, sum((record) => num(record.taxDeduction))),
    heading("GSIS"),
    line("Life and Retirement Insurance Premium", sum((record) => num(record.gsisDeduction)), true),
    ...loanLines("gsis", true),
    heading("HDMF"),
    line("Pag-IBIG Premium", sum((record) => num(record.pagibigDeduction)), true),
    ...loanLines("hdmf", true),
    line("PhilHealth Contribution", sum((record) => num(record.philhealthDeduction))),
    ...loanLines("other", false),
    line("Social Security System Contribution", sum((record) => num(record.sssDeduction))),
    line("Other Deductions / Loans", oneTimeOther),
    line("Leave Without Pay/Undertime", lwop)
  ];

  // Loans on record that could not be deducted (net pay floor) — the
  // employee pays these directly to the lender.
  const undeducted = records.flatMap((record) => jsonList(record.undeductedItems).map((item) => ({
    label: item.label,
    reference: item.reference || "",
    amount: round2(item.amount),
    reason: item.reason || "",
    period: formatPeriod(record.payPeriodStart, record.payPeriodEnd)
  })));

  const grossEarned = round2(compensations.reduce((total, item) => total + item.amount, 0));
  const totalDeductions = round2(sum((record) => num(record.totalDeduction)) + lwop);
  const totalNet = sum((record) => num(record.netSalary));

  // First/Second Half: the net pay of each semi-monthly payslip. A monthly
  // payslip's net is split evenly (first half rounded down to the peso)
  // except PERA, which is paid in full with the first half.
  const semi = records.filter((record) => record.payFrequency === "semi_monthly");
  const monthly = records.filter((record) => record.payFrequency !== "semi_monthly");
  let firstHalf = null;
  let secondHalf = null;
  if (monthly.length) {
    const monthlyNet = round2(monthly.reduce((total, record) => total + num(record.netSalary), 0));
    const monthlyPera = Math.min(monthlyNet, round2(monthly.reduce((total, record) => total + num(record.pera), 0)));
    firstHalf = round2(Math.floor((monthlyNet - monthlyPera) / 2) + monthlyPera);
    secondHalf = round2(monthlyNet - firstHalf);
  }
  const firstRecord = semi.find(isFirstHalf);
  const secondRecord = semi.find((record) => !isFirstHalf(record));
  if (firstRecord) firstHalf = round2((firstHalf || 0) + num(firstRecord.netSalary));
  if (secondRecord) secondHalf = round2((secondHalf || 0) + num(secondRecord.netSalary));

  const start = records[0]?.payPeriodStart;
  const end = records.reduce((latest, record) => (String(record.payPeriodEnd) > String(latest) ? record.payPeriodEnd : latest), records[0]?.payPeriodEnd || "");
  const pendingHalf = semi.length > 0 && !monthly.length && (!firstRecord || !secondRecord)
    ? (firstRecord ? "second" : "first")
    : null;

  return {
    records,
    periodLabel: start ? formatPayslipPeriod(start, end) : "",
    compensations,
    deductions,
    grossEarned,
    totalDeductions,
    firstHalf,
    secondHalf,
    totalNet,
    undeducted,
    pendingHalf,
    hasDraft: records.some((record) => record.payslipStatus && record.payslipStatus !== "released"),
    employerShare: sum((record) => num(record.employerContribution)),
    remarks: records.map((record) => record.remarks).filter(Boolean)
  };
};

/** Prints only the payslip document (see the print rules in index.css). */
export const printPayslip = () => {
  document.body.classList.add("printing-payslip");
  const cleanup = () => {
    document.body.classList.remove("printing-payslip");
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  // Some browsers do not fire afterprint; never leave the class behind.
  setTimeout(cleanup, 1000);
};
