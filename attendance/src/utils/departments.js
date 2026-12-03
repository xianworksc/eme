// Municipal offices/departments used across the system.
export const DEPARTMENTS = [
  { value: "tourism", label: "Tourism" },
  { value: "mayor's office", label: "Mayor's Office" },
  { value: "hrmo", label: "HRMO" },
  { value: "sb", label: "SB" },
  { value: "vice mayor office", label: "Vice Mayor Office" },
  { value: "mpdo", label: "MPDO" },
  { value: "mswdo", label: "MSWDO" },
  { value: "meo", label: "MEO" },
  { value: "mao", label: "MAO" },
  { value: "budget", label: "Budget" },
  { value: "malasakit", label: "Malasakit" },
  { value: "gad", label: "GAD" },
  { value: "bac", label: "BAC" },
  { value: "treasurer", label: "Treasurer" },
  { value: "accounting", label: "Accounting" },
  { value: "masso", label: "MASSO" },
  { value: "gso", label: "GSO" },
  { value: "mcr", label: "MCR" }
];

export const UNASSIGNED_DEPARTMENT_LABEL = "Unassigned";

const LABELS = DEPARTMENTS.reduce((accumulator, department) => {
  accumulator[department.value] = department.label;
  return accumulator;
}, {});

export const formatDepartmentLabel = (value) => {
  const normalized = String(value || "").trim().toLowerCase();

  if (!normalized) {
    return UNASSIGNED_DEPARTMENT_LABEL;
  }

  if (normalized === "mayors office") {
    return "Mayor's Office";
  }

  return LABELS[normalized] || String(value).toUpperCase();
};
