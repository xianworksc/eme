import { getAuthToken } from "./authSession";

// Semi-monthly payroll helpers shared by the batch payroll page and the
// employee "My Payslips" page.

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const MONTH_OPTIONS = MONTHS.map((label, index) => ({ value: index + 1, label }));

const pad = (value) => String(value).padStart(2, "0");

export const semiMonthlyPeriod = (year, month, half) => {
  const last = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  const start = `${year}-${pad(month)}-${Number(half) === 1 ? "01" : "16"}`;
  const end = `${year}-${pad(month)}-${Number(half) === 1 ? "15" : pad(last)}`;
  return { year: Number(year), month: Number(month), half: Number(half), start, end, label: formatPeriod(start, end) };
};

/** The pay period to prepare by default: the current half of the month. */
export const defaultBatchPeriod = (date = new Date()) => ({
  year: date.getFullYear(),
  month: date.getMonth() + 1,
  half: date.getDate() <= 15 ? 1 : 2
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

/** Rows of a payslip for display/printing. */
export const payslipLines = (payslip) => {
  const p = payslip || {};
  const n = (value) => Number(value || 0);
  const breakdown = p.deductionBreakdown || {};
  const earnings = [
    { label: "Basic pay", amount: n(p.basicSalary) },
    { label: p.employeeCategory === "regular" ? "PERA / allowance" : "Allowance", amount: n(p.allowance) },
    { label: `Overtime (${n(p.overtimeHours)} h)`, amount: n(p.overtimePay) }
  ].filter((line, index) => index === 0 || line.amount > 0);
  const taxLabel = breakdown.tax?.mode === "ewt_pt" ? "Withholding tax (EWT + percentage tax)"
    : breakdown.tax?.mode === "pt_only" ? "Percentage tax" : "Withholding tax";
  const deductions = [
    { label: "GSIS (personal share)", amount: n(p.gsisDeduction) },
    { label: "SSS", amount: n(p.sssDeduction) },
    { label: "PhilHealth", amount: n(p.philhealthDeduction) },
    { label: "Pag-IBIG", amount: n(p.pagibigDeduction) },
    { label: taxLabel, amount: n(p.taxDeduction) },
    { label: "Other deductions (loans, etc.)", amount: n(p.otherDeduction) }
  ].filter((line) => line.amount > 0);
  return { earnings, deductions };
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
