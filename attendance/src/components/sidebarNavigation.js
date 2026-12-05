import {
  Banknote,
  BarChart3,
  CalendarClock,
  CalendarDays,
  Contact,
  FileSpreadsheet,
  Layers,
  LayoutDashboard,
  Receipt,
  Settings,
  Wallet
} from "lucide-react";

// Every page in the sidebar, defined once. `roles` lists who may see it
// (it must match the allowedRoles of the route in App.jsx).
const PAGES = {
  adminDashboard: { label: "Dashboard", to: "/admin/dashboard", icon: LayoutDashboard, roles: ["admin"] },
  staffDashboard: { label: "Dashboard", to: "/staff/dashboard", icon: LayoutDashboard, roles: ["hr", "accounting", "staff"] },
  // Every employee's own released payslips.
  myPayslips: { label: "My Payslips", to: "/my-payslips", icon: Receipt, roles: ["hr", "accounting", "staff"] },
  // Employees and their login accounts are one record, so the directory,
  // account access and batch upload live in one collapsible group.
  employees: {
    label: "Employees",
    to: "/employees",
    icon: Contact,
    roles: ["admin", "hr"],
    children: [
      { label: "Directory", to: "/employees", exact: true },
      { label: "Accounts & Access", to: "/employees/accounts" },
      { label: "Batch Upload", to: "/employees/import" }
    ]
  },
  attendance: { label: "Attendance Records", to: "/attendance/records", icon: FileSpreadsheet, roles: ["admin", "hr"] },
  officialTime: { label: "Official Time", to: "/official-time", icon: CalendarClock, roles: ["admin", "hr"] },
  leaves: { label: "Leave Tracking", to: "/leaves", icon: CalendarDays, roles: ["admin", "hr"] },
  batchPayroll: { label: "Semi-Monthly Payroll", to: "/payroll/batch", icon: Layers, roles: ["admin", "hr", "accounting"] },
  accounting: { label: "Payroll & Accounting", to: "/accounting", icon: Wallet, roles: ["admin", "accounting"] },
  salaryGrades: { label: "Salary Grades", to: "/salary-grades", icon: Banknote, roles: ["admin", "hr", "accounting"] },
  forecasting: { label: "Absence Forecasting", to: "/admin/forecasting", icon: BarChart3, roles: ["admin"] },
  settings: { label: "Settings", to: "/settings", icon: Settings, roles: ["admin", "hr", "accounting", "staff"] }
};

// Sidebar order: daily overview first, then the people → time → pay workflow
// HR and accounting follow, then system administration. Absence forecasting
// is attendance analytics, so it closes the Time & Attendance group.
const SECTIONS = [
  { id: "overview", label: null, items: ["adminDashboard", "staffDashboard", "myPayslips"] },
  { id: "people", label: "People", items: ["employees"] },
  { id: "time", label: "Time & Attendance", items: ["attendance", "officialTime", "leaves", "forecasting"] },
  { id: "payroll", label: "Payroll", items: ["batchPayroll", "accounting", "salaryGrades"] },
  { id: "system", label: "System", items: ["settings"] }
];

export const ROLE_LABELS = {
  admin: "Administrator",
  hr: "Human Resources",
  accounting: "Accounting",
  staff: "Staff"
};

const normalizeRole = (roleValue) => {
  const role = String(roleValue || "staff").trim().toLowerCase();
  return ROLE_LABELS[role] ? role : "staff";
};

/** Sections (with headings) visible to a role; empty sections are dropped. */
export const getSidebarSections = (roleValue) => {
  const role = normalizeRole(roleValue);
  const sections = SECTIONS
    .map((section) => ({
      id: section.id,
      label: section.label,
      items: section.items.map((key) => PAGES[key]).filter((page) => page.roles.includes(role))
    }))
    .filter((section) => section.items.length > 0);

  // With only one or two links (staff) headings add noise, not structure.
  const total = sections.reduce((sum, section) => sum + section.items.length, 0);
  return total <= 3 ? sections.map((section) => ({ ...section, label: null })) : sections;
};

/** Flat, ordered list of links for a role (kept for existing callers). */
export const getSidebarNavigation = (roleValue) =>
  getSidebarSections(roleValue).flatMap((section) => section.items.flatMap((item) => item.children || [item]));

/** True when `pathname` belongs to the sidebar link `to` (`exact` = no sub-pages). */
export const isNavItemActive = (pathname, to, exact = false) =>
  pathname === to || (!exact && String(pathname || "").startsWith(`${to}/`));

/** True when `pathname` is any page of a (possibly grouped) sidebar item. */
export const isNavGroupActive = (pathname, item) =>
  item.children
    ? item.children.some((child) => isNavItemActive(pathname, child.to, child.exact))
    : isNavItemActive(pathname, item.to);
