import {
  Banknote,
  BarChart3,
  CalendarClock,
  CalendarDays,
  CalendarHeart,
  Contact,
  Hourglass,
  FileSpreadsheet,
  HandCoins,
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
  // Every employee's own wellness leave, service credits and leave.
  myLeaveCredits: { label: "My Leave Credits", to: "/my-leave-credits", icon: CalendarHeart, roles: ["hr", "accounting", "staff"] },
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
  // Compensatory overtime credits (COC) and their use as CTO.
  serviceCredits: { label: "Service Credits", to: "/service-credits", icon: Hourglass, roles: ["admin", "hr"] },
  batchPayroll: { label: "Payroll", to: "/payroll/batch", icon: Layers, roles: ["admin", "hr", "accounting"] },
  loanDeductions: { label: "Loans & Deductions", to: "/payroll/deductions", icon: HandCoins, roles: ["admin", "hr", "accounting"] },
  accounting: { label: "Payroll & Accounting", to: "/accounting", icon: Wallet, roles: ["admin", "accounting"] },
  salaryGrades: { label: "Salary Grades", to: "/salary-grades", icon: Banknote, roles: ["admin", "hr", "accounting"] },
  forecasting: { label: "Absence Forecasting", to: "/admin/forecasting", icon: BarChart3, roles: ["admin"] },
  // Each settings area has its own page; children are filtered by role too
  // (a child without `roles` is visible to everyone who sees the group).
  settings: {
    label: "Settings",
    to: "/settings",
    icon: Settings,
    roles: ["admin", "hr", "accounting", "staff"],
    children: [
      { label: "Account", to: "/settings", exact: true },
      { label: "Organization & Branding", to: "/settings/organization", roles: ["admin"] },
      { label: "Payslip & PERA", to: "/settings/payslip", roles: ["admin"] },
      { label: "Loan & Deduction Types", to: "/settings/loan-types", roles: ["admin"] },
      { label: "Service Credits", to: "/settings/service-credits", roles: ["admin", "hr"] },
      { label: "System Theme", to: "/settings/theme", roles: ["admin"] },
      { label: "Government Deductions", to: "/settings/deductions", roles: ["admin", "hr", "accounting"] }
    ]
  }
};

/**
 * The page as `role` sees it: children the role may not open are removed,
 * and a group left with a single child becomes a plain link to that child.
 */
const pageForRole = (page, role) => {
  if (!page.children) return page;
  const children = page.children.filter((child) => !child.roles || child.roles.includes(role));
  if (children.length <= 1) {
    const { children: _children, ...link } = page;
    return { ...link, to: children[0]?.to || page.to };
  }
  return { ...page, children };
};

// Sidebar order: daily overview first, then the people → time → pay workflow
// HR and accounting follow, then system administration. Absence forecasting
// is attendance analytics, so it closes the Time & Attendance group.
const SECTIONS = [
  { id: "overview", label: null, items: ["adminDashboard", "staffDashboard", "myPayslips", "myLeaveCredits"] },
  { id: "people", label: "People", items: ["employees"] },
  { id: "time", label: "Time & Attendance", items: ["attendance", "officialTime", "leaves", "serviceCredits", "forecasting"] },
  { id: "payroll", label: "Payroll", items: ["batchPayroll", "loanDeductions", "accounting", "salaryGrades"] },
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
      items: section.items
        .map((key) => PAGES[key])
        .filter((page) => page.roles.includes(role))
        .map((page) => pageForRole(page, role))
    }))
    .filter((section) => section.items.length > 0);

  // With only a few links (staff) headings add noise, not structure.
  const total = sections.reduce((sum, section) => sum + section.items.length, 0);
  return total <= 4 ? sections.map((section) => ({ ...section, label: null })) : sections;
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
