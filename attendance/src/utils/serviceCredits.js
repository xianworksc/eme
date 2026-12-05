import { getAuthToken } from "./authSession";

// Service credits: Compensatory Overtime Credits (COC) and Compensatory
// Time-Off (CTO), CSC-DBM Joint Circular No. 2, s. 2004 (as amended by
// JC No. 2-A, s. 2005). The rules are applied by the API
// (backend/utils/serviceCredits.js); these are labels and requests.

export const DAY_TYPE_LABELS = {
  workday: "Workday (after official time)",
  rest_day: "Weekend / day off",
  holiday: "Holiday"
};
export const DAY_TYPE_MULTIPLIERS = { workday: 1, rest_day: 1.5, holiday: 1.5 };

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
