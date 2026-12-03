import { getAuthToken } from "./authSession";

export const SALARY_GRADE_COUNT = 33;

/** SG 33 only has Steps 1–2; every other grade has Steps 1–8. */
export const stepCountForGrade = (grade) => (Number(grade) === 33 ? 2 : 8);

const pesoFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2
});

const pesoCentsFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

/** Always two decimals — for daily rates and other non-whole amounts. */
export const formatPesoCents = (value) => (Number.isFinite(Number(value)) ? pesoCentsFormatter.format(Number(value)) : "—");

export const formatPeso = (value) => (Number.isFinite(Number(value)) ? pesoFormatter.format(Number(value)) : "—");

export const formatGradeLabel = (grade, step) => {
  if (!grade) return "";
  return step ? `SG-${grade} Step ${step}` : `SG-${grade}`;
};

export const formatTrancheYear = (effectiveDate) => String(effectiveDate || "").slice(0, 4);

export const formatEffectiveDate = (effectiveDate) => {
  if (!effectiveDate) return "";
  const date = new Date(`${effectiveDate}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? effectiveDate
    : date.toLocaleDateString("en-PH", { year: "numeric", month: "long", day: "numeric" });
};

/** Monthly salary for a grade/step from a schedule returned by the API. */
export const rateFromSchedule = (schedule, grade, step) =>
  schedule?.grades?.[Number(grade) - 1]?.steps?.[Number(step) - 1]?.monthlySalary ?? null;

export const fetchSalarySchedule = async (API, { tranche } = {}) => {
  const query = tranche ? `?tranche=${encodeURIComponent(tranche)}` : "";
  const res = await fetch(`${API}/api/salary-grades/schedule${query}`, {
    headers: { Authorization: `Bearer ${getAuthToken()}` }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || "Failed to load the salary schedule.");
  return data;
};

export const saveEmployeeSalaryGrade = async (API, userId, { salaryGrade, salaryStep }) => {
  const res = await fetch(`${API}/api/admin/users/${userId}/salary-grade`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAuthToken()}` },
    body: JSON.stringify({ salaryGrade, salaryStep })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || "Failed to save the salary grade.");
  return data;
};

export const saveSalaryScheduleSettings = async (API, { tranche, adoptionRate }) => {
  const res = await fetch(`${API}/api/salary-grades/settings`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAuthToken()}` },
    body: JSON.stringify({ tranche, adoptionRate })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || "Failed to save salary schedule settings.");
  return data;
};
