import { getAuthToken } from "./authSession";

const API = () => import.meta.env.VITE_API_URL || "";

/** Calls the face attendance API; always resolves to { ok, status, data }. */
export const faceApiRequest = async (path, { method = "GET", body, auth = true } = {}) => {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth) headers.Authorization = `Bearer ${getAuthToken()}`;

  const response = await fetch(`${API()}/api/face-attendance${path}`, {
    method,
    headers,
    cache: "no-store",
    body: body === undefined ? undefined : JSON.stringify(body)
  });

  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  return { ok: response.ok, status: response.status, data };
};

export const formatClock12 = (value) => {
  if (!value) return "—";
  const [hour, minute] = String(value).split(":").map(Number);
  if (!Number.isFinite(hour)) return value;
  return `${((hour + 11) % 12) + 1}:${String(minute || 0).padStart(2, "0")} ${hour >= 12 ? "PM" : "AM"}`;
};

export const SLOT_LABELS = {
  amTimeIn: "AM time in",
  amTimeOut: "AM time out",
  pmTimeIn: "PM time in",
  pmTimeOut: "PM time out"
};
