import { getAuthToken } from "./authSession";

// Service credits: Compensatory Overtime Credits (COC) and Compensatory
// Time-Off (CTO), CSC-DBM Joint Circular No. 2, s. 2004 (as amended by
// JC No. 2-A, s. 2005). The rules are applied by the API
// (backend/utils/serviceCredits.js); these are labels and requests.

export const DAY_TYPE_LABELS = {
  workday: "Workday (after official time)",
  rest_day: "Weekend / day off",
  holiday: "Holiday",
  // COC already earned before it was kept here (Certificate of COC Earned /
  // leave card), entered directly in COC hours.
  beginning_balance: "Beginning balance (carried over)"
};
export const DAY_TYPE_MULTIPLIERS = { workday: 1, rest_day: 1.5, holiday: 1.5, beginning_balance: 1 };
export const isCarriedOver = (dayType) => dayType === "beginning_balance";

// Wellness leave, CSC MC No. 01, s. 2026 (backend/utils/wellnessLeave.js).
export const WELLNESS_RULES = { daysPerYear: 5, maxConsecutiveDays: 3, filingLeadDays: 5 };
export const formatDays = (value) => {
  const number = Number(value || 0);
  const text = Number.isInteger(number) ? String(number) : String(Number(number.toFixed(2)));
  return `${text} day${number === 1 ? "" : "s"}`;
};

export const formatHours = (value) => {
  const number = Number(value || 0);
  const text = Number.isInteger(number) ? String(number) : number.toFixed(2).replace(/0$/, "");
  return `${text} h`;
};

export const formatDate = (value, options = { month: "short", day: "numeric", year: "numeric" }) => {
  if (!value) return "—";
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("en-PH", options);
};

/** "Nov 20–23, 2026", "Nov 30 – Dec 1, 2026", or one date. */
export const formatDateRange = (start, end) => {
  const a = String(start || "").slice(0, 10);
  const b = String(end || "").slice(0, 10);
  if (!b || b === a) return formatDate(a);
  if (a.slice(0, 4) !== b.slice(0, 4)) return `${formatDate(a)} – ${formatDate(b)}`;
  const year = a.slice(0, 4);
  if (a.slice(0, 7) === b.slice(0, 7)) return `${formatDate(a, { month: "short", day: "numeric" })}–${Number(b.slice(8, 10))}, ${year}`;
  return `${formatDate(a, { month: "short", day: "numeric" })} – ${formatDate(b, { month: "short", day: "numeric" })}, ${year}`;
};

const request = async (API, path, { method = "GET", body } = {}) => {
  const res = await fetch(`${API || ""}${path}`, {
    method,
    cache: "no-store",
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${getAuthToken()}`
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Request failed.");
  return data;
};

export const fetchServiceCreditEmployees = (API, office) => request(API, `/api/service-credits/employees?${new URLSearchParams(office && office !== "all" ? { office } : {})}`);
export const fetchServiceCredits = (API, userId) => request(API, `/api/service-credits?${new URLSearchParams({ userId })}`);
export const fetchMyServiceCredits = (API) => request(API, "/api/service-credits/me");
export const fetchCocSuggestions = (API, userId, month) => request(API, `/api/service-credits/suggestions?${new URLSearchParams({ userId, month })}`);
export const createCocEntry = (API, body) => request(API, "/api/service-credits", { method: "POST", body });
export const updateCocEntry = (API, id, body) => request(API, `/api/service-credits/${id}`, { method: "PUT", body });
export const deleteCocEntry = (API, id) => request(API, `/api/service-credits/${id}`, { method: "DELETE" });
// Leave filed with pay (vacation, sick, emergency, other) and CTO are paid
// from service credits; wellness, maternity and paternity leave are not.
export const CHARGED_LEAVE_TYPES = ["annual", "sick", "emergency", "other"];
export const chargesServiceCredits = ({ leaveType, payType }) => leaveType === "cto" || (CHARGED_LEAVE_TYPES.includes(leaveType) && payType !== "without_pay");
export const checkLeaveCredits = (API, body) => request(API, "/api/leaves/credit-check", { method: "POST", body });
export const fetchWellnessBalance = (API, userId, year) => request(API, `/api/leaves/wellness?${new URLSearchParams({ userId, ...(year ? { year } : {}) })}`);
export const applyMyWellnessLeave = (API, body) => request(API, "/api/leaves/me/wellness", { method: "POST", body });
export const cancelMyLeave = (API, id) => request(API, `/api/leaves/me/${id}`, { method: "DELETE" });
export const fetchMyLeaves = (API, year) => request(API, `/api/leaves/me${year ? `?${new URLSearchParams({ year })}` : ""}`);
export const fetchServiceCreditSettings = (API) => request(API, "/api/settings/service-credits");
export const saveServiceCreditSettings = (API, body) => request(API, "/api/settings/service-credits", { method: "PUT", body });
