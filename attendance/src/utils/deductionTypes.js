// Loan / deduction lines of the payslip (mirrors backend/utils/payslipDeductions.js).
// The admin can rename, hide or add types in Settings ▸ Loan & Deduction Types.

export const DEDUCTION_GROUPS = [
  { id: "gsis", label: "GSIS" },
  { id: "hdmf", label: "Pag-IBIG (HDMF)" },
  { id: "other", label: "Other lenders" }
];

export const DEDUCTION_GROUP_LABELS = Object.fromEntries(DEDUCTION_GROUPS.map((group) => [group.id, group.label]));

export const DEFAULT_DEDUCTION_TYPES = [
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
].map((type) => ({ ...type, active: true, builtIn: true }));

export const DEFAULT_MINIMUM_NET_PAY = 5000;

/** Saved types, or the defaults when settings have not loaded yet. */
export const deductionTypesOf = (settings) => (
  Array.isArray(settings?.deductionTypes) && settings.deductionTypes.length ? settings.deductionTypes : DEFAULT_DEDUCTION_TYPES
);

export const deductionTypeLabel = (types, typeId) => types.find((type) => type.id === typeId)?.label || typeId;

/** Parses a JSON column that may arrive as a string. */
export const jsonList = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
};
