import { useEffect, useState } from "react";
import { DEFAULT_DEDUCTION_TYPES, DEFAULT_MINIMUM_NET_PAY } from "./deductionTypes";
import { getAuthToken } from "./authSession";

// Organization branding (name, contact details, logos) and payslip settings
// (certifying officer, PERA), set by an admin in Settings.
//
// The organization is public (the login page shows it), fetched once at
// startup and cached in localStorage so names and logos render right away.
// Components subscribe with useOrganization(); saving in Settings broadcasts
// the change to every open page.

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
  pera: { monthlyAmount: 2000, categories: ["regular"] },
  deductionTypes: DEFAULT_DEDUCTION_TYPES,
  minimumNetPay: DEFAULT_MINIMUM_NET_PAY
});

export const EMPLOYEE_CATEGORY_OPTIONS = [
  { id: "regular", label: "Regular (plantilla)" },
  { id: "cos", label: "Contract of Service (COS)" },
  { id: "job_order", label: "Job Order (JO)" }
];

const ORG_STORAGE_KEY = "organizationSettings";
const ORG_EVENT = "organization-settings-changed";
const PAYSLIP_EVENT = "payslip-settings-changed";

const apiBase = () => import.meta.env.VITE_API_URL || "";

/** Absolute URL for an uploaded image path such as /uploads/branding/x.png. */
export const assetUrl = (path) => {
  if (!path) return "";
  if (/^(https?:|data:|blob:)/i.test(path)) return path;
  return `${apiBase()}${path}`;
};

const withOrganizationDefaults = (value) => ({ ...DEFAULT_ORGANIZATION, ...(value && typeof value === "object" ? value : {}) });
const withPayslipDefaults = (value) => {
  const source = value && typeof value === "object" ? value : {};
  return { ...DEFAULT_PAYSLIP_SETTINGS, ...source, pera: { ...DEFAULT_PAYSLIP_SETTINGS.pera, ...(source.pera || {}) } };
};

let organizationCache = null;
let payslipCache = null;
let payslipRequest = null;

export const getCachedOrganization = () => {
  if (organizationCache) return organizationCache;
  try {
    organizationCache = withOrganizationDefaults(JSON.parse(localStorage.getItem(ORG_STORAGE_KEY) || "null"));
  } catch {
    organizationCache = withOrganizationDefaults(null);
  }
  return organizationCache;
};

/** Window title: "<system name> · <organization>". */
const applyDocumentTitle = (organization) => {
  if (typeof document === "undefined") return;
  document.title = [organization.systemName, organization.name].filter(Boolean).join(" · ") || "Attendance System";
};

export const applyOrganization = (value) => {
  const organization = withOrganizationDefaults(value);
  organizationCache = organization;
  try {
    localStorage.setItem(ORG_STORAGE_KEY, JSON.stringify(organization));
  } catch {
    // Storage may be unavailable; the in-memory cache is enough.
  }
  applyDocumentTitle(organization);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(ORG_EVENT, { detail: organization }));
  }
  return organization;
};

/** Loads the organization from the server (called once at startup). */
export const fetchOrganization = async () => {
  applyDocumentTitle(getCachedOrganization());
  try {
    const res = await fetch(`${apiBase()}/api/settings/organization`);
    if (!res.ok) return getCachedOrganization();
    const data = await res.json();
    return applyOrganization(data.organization);
  } catch {
    return getCachedOrganization();
  }
};

/** The current organization branding; re-renders when an admin changes it. */
export const useOrganization = () => {
  const [organization, setOrganization] = useState(getCachedOrganization);
  useEffect(() => {
    const handler = (event) => setOrganization(withOrganizationDefaults(event.detail));
    window.addEventListener(ORG_EVENT, handler);
    return () => window.removeEventListener(ORG_EVENT, handler);
  }, []);
  return organization;
};

const authorizedRequest = async (path, { method = "GET", body, formData } = {}) => {
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${getAuthToken()}`
    },
    body: formData || (body ? JSON.stringify(body) : undefined)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || data.error || "Request failed.");
  return data;
};

const applyPayslipSettings = (value) => {
  payslipCache = withPayslipDefaults(value);
  window.dispatchEvent(new CustomEvent(PAYSLIP_EVENT, { detail: payslipCache }));
  return payslipCache;
};

/** Payslip settings (signed-in users); fetched once and shared. */
export const fetchPayslipSettings = async ({ refresh = false } = {}) => {
  if (payslipCache && !refresh) return payslipCache;
  if (!payslipRequest || refresh) {
    payslipRequest = authorizedRequest("/api/settings/payslip")
      .then((data) => applyPayslipSettings(data.payslip))
      .catch(() => payslipCache || withPayslipDefaults(null))
      .finally(() => { payslipRequest = null; });
  }
  return payslipRequest;
};

export const usePayslipSettings = () => {
  const [settings, setSettings] = useState(() => payslipCache || withPayslipDefaults(null));
  useEffect(() => {
    let active = true;
    fetchPayslipSettings().then((value) => { if (active) setSettings(value); });
    const handler = (event) => setSettings(withPayslipDefaults(event.detail));
    window.addEventListener(PAYSLIP_EVENT, handler);
    return () => {
      active = false;
      window.removeEventListener(PAYSLIP_EVENT, handler);
    };
  }, []);
  return settings;
};

// --- Admin -----------------------------------------------------------------

export const loadOrganizationSettings = () => authorizedRequest("/api/settings/organization");

export const saveOrganizationSettings = async (changes) => {
  const data = await authorizedRequest("/api/settings/organization", { method: "PUT", body: changes });
  applyOrganization(data.organization);
  return data;
};

export const loadPayslipSettings = () => authorizedRequest("/api/settings/payslip");

export const savePayslipSettings = async (changes) => {
  const data = await authorizedRequest("/api/settings/payslip", { method: "PUT", body: changes });
  applyPayslipSettings(data.payslip);
  return data;
};

/** slot: "logo" | "secondaryLogo" | "signature" */
export const uploadBrandingImage = async (slot, file) => {
  const formData = new FormData();
  formData.append("image", file);
  const data = await authorizedRequest(`/api/settings/images/${slot}`, { method: "POST", formData });
  if (data.organization) applyOrganization(data.organization);
  if (data.payslip) applyPayslipSettings(data.payslip);
  return data;
};
