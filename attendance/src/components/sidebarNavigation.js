import {
  Banknote,
  BarChart3,
  CalendarClock,
  Contact,
  CalendarDays,
  FileSpreadsheet,
  LayoutDashboard,
  Settings,
  UserCircle,
  Users,
  Wallet
} from "lucide-react";

export const getSidebarNavigation = (roleValue) => {
  const role = String(roleValue || "staff").trim().toLowerCase();
  const items = [
    {
      label: role === "admin" ? "Admin Dashboard" : "Staff Dashboard",
      to: role === "admin" ? "/admin/dashboard" : "/staff/dashboard",
      icon: LayoutDashboard
    }
  ];

  if (role === "admin") {
    items.push(
      { label: "Employees", to: "/employees", icon: Contact },
      { label: "Salary Grades", to: "/salary-grades", icon: Banknote },
      { label: "Official Time", to: "/official-time", icon: CalendarClock },
      { label: "Attendance Records", to: "/attendance/records", icon: FileSpreadsheet },
      { label: "Leave Tracking", to: "/leaves", icon: CalendarDays },
      { label: "Accounting", to: "/accounting", icon: Wallet },
      { label: "Forecasting", to: "/admin/forecasting", icon: BarChart3 },
      { label: "Manage Users", to: "/admin/users", icon: Users }
    );
  } else if (role === "hr") {
    items.push(
      { label: "Employees", to: "/employees", icon: Contact },
      { label: "Salary Grades", to: "/salary-grades", icon: Banknote },
      { label: "Official Time", to: "/official-time", icon: CalendarClock },
      { label: "Attendance Records", to: "/attendance/records", icon: FileSpreadsheet },
      { label: "Leave Tracking", to: "/leaves", icon: CalendarDays },
      { label: "Manage Users", to: "/admin/users", icon: Users }
    );
  } else if (role === "accounting") {
    items.push(
      { label: "Accounting", to: "/accounting", icon: Wallet },
      { label: "Salary Grades", to: "/salary-grades", icon: Banknote }
    );
  }

  items.push({ label: "Settings", to: "/settings", icon: Settings });
  return items;
};
