import {
  Banknote,
  BarChart3,
  CalendarClock,
  CalendarDays,
  Contact,
  FileSpreadsheet,
  LayoutDashboard,
  ScanFace,
  ShieldCheck,
  Settings,
  Users,
  Wallet
} from "lucide-react";

// Every page in the sidebar, defined once. `roles` lists who may see it
// (it must match the allowedRoles of the route in App.jsx).
const PAGES = {
  adminDashboard: { label: "Dashboard", to: "/admin/dashboard", icon: LayoutDashboard, roles: ["admin"] },
  staffDashboard: { label: "Dashboard", to: "/staff/dashboard", icon: LayoutDashboard, roles: ["hr", "accounting", "staff"] },
  faceAttendance: { label: "Face Attendance", to: "/face-attendance", icon: ScanFace, roles: ["admin", "hr", "accounting", "staff"] },
  faceVerification: { label: "Face Verification", to: "/attendance/face", icon: ShieldCheck, roles: ["admin", "hr"] },
  employees: { label: "Employees", to: "/employees", icon: Contact, roles: ["admin", "hr"] },
  attendance: { label: "Attendance Records", to: "/attendance/records", icon: FileSpreadsheet, roles: ["admin", "hr"] },
  officialTime: { label: "Official Time", to: "/official-time", icon: CalendarClock, roles: ["admin", "hr"] },
  leaves: { label: "Leave Tracking", to: "/leaves", icon: CalendarDays, roles: ["admin", "hr"] },
  accounting: { label: "Payroll & Accounting", to: "/accounting", icon: Wallet, roles: ["admin", "accounting"] },
  salaryGrades: { label: "Salary Grades", to: "/salary-grades", icon: Banknote, roles: ["admin", "hr", "accounting"] },
  forecasting: { label: "Absence Forecasting", to: "/admin/forecasting", icon: BarChart3, roles: ["admin"] },
  users: { label: "User Accounts", to: "/admin/users", icon: Users, roles: ["admin", "hr"] },
  settings: { label: "Settings", to: "/settings", icon: Settings, roles: ["admin", "hr", "accounting", "staff"] }
};

// Sidebar order: daily overview first, then the people → time → pay workflow
// HR and accounting follow, then system administration. Absence forecasting
// is attendance analytics, so it closes the Time & Attendance group.
const SECTIONS = [
  { id: "overview", label: null, items: ["adminDashboard", "staffDashboard", "faceAttendance"] },
  { id: "people", label: "People", items: ["employees"] },
  { id: "time", label: "Time & Attendance", items: ["attendance", "faceVerification", "officialTime", "leaves", "forecasting"] },
  { id: "payroll", label: "Payroll", items: ["accounting", "salaryGrades"] },
  { id: "system", label: "System", items: ["users", "settings"] }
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
  getSidebarSections(roleValue).flatMap((section) => section.items);

/** True when `pathname` belongs to the sidebar link `to`. */
export const isNavItemActive = (pathname, to) =>
  pathname === to || String(pathname || "").startsWith(`${to}/`);
