import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  Building2,
  Contact,
  Layers,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Sun,
  UserCheck,
  Users,
  X
} from "lucide-react";
import DataTable from "datatables.net-react";
import DT from "datatables.net-dt";
import "datatables.net-buttons-dt";
import "datatables.net-buttons/js/buttons.html5.mjs";
import "datatables.net-buttons/js/buttons.print.mjs";
import "datatables.net-buttons/js/buttons.colVis.mjs";
import "datatables.net-rowgroup-dt";
import "datatables.net-responsive-dt";
import JSZip from "jszip";
import "datatables.net-dt/css/dataTables.dataTables.css";
import "datatables.net-buttons-dt/css/buttons.dataTables.css";
import "datatables.net-rowgroup-dt/css/rowGroup.dataTables.css";
import "datatables.net-responsive-dt/css/responsive.dataTables.css";
import PageSkeleton from "../components/PageSkeleton";
import SidebarBranding from "../components/SidebarBranding";
import { getSidebarNavigation } from "../components/sidebarNavigation";
import { clearAuthSession, getAuthToken, getAuthUserFromToken } from "../utils/authSession";
import { getNetworkBasedSkeletonDelay, wait } from "../utils/networkSkeleton";
import { formatDepartmentLabel, UNASSIGNED_DEPARTMENT_LABEL } from "../utils/departments";

// Excel export needs JSZip.
window.JSZip = JSZip;
// `use` here registers the DataTables library; it is not a React hook.
// eslint-disable-next-line react-hooks/rules-of-hooks
DataTable.use(DT);

const ALL_DEPARTMENTS = "__all__";

const escapeHtml = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const initialsOf = (name) =>
  String(name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "?";

const ROLE_LABELS = {
  admin: "Admin",
  hr: "HR",
  staff: "Staff",
  accounting: "Accounting",
  "campus-admin": "Office Admin"
};

const CATEGORY_LABELS = {
  regular: "Regular",
  cos: "Contract of Service",
  job_order: "Job Order"
};

const CATEGORY_BADGE = {
  regular: "dt-badge dt-badge--success",
  cos: "dt-badge dt-badge--info",
  job_order: "dt-badge dt-badge--warning"
};

const DASH = '<span class="dt-muted">&mdash;</span>';

// Each renderer returns plain text for sorting/searching/exporting and HTML
// for display.
const columns = [
  {
    data: "departmentLabel",
    title: "Department",
    name: "department",
    visible: false
  },
  {
    data: "employeeBiometricId",
    title: "Employee ID",
    type: "string",
    className: "dt-nowrap dt-left",
    responsivePriority: 4,
    render: (data, type) => {
      if (type !== "display") return data || "";
      return data ? `<span class="dt-mono">${escapeHtml(data)}</span>` : '<span class="dt-muted">Not set</span>';
    }
  },
  {
    data: "CompleteName",
    title: "Employee",
    responsivePriority: 1,
    render: (data, type, row) => {
      if (type === "sort" || type === "type") return String(data || "").toLowerCase();
      if (type !== "display") return type === "filter" ? `${data || ""} ${row.email || ""}` : data || "";

      const avatar = row.profilePictureUrl
        ? `<img src="${escapeHtml(row.profilePictureUrl)}" alt="" class="dt-avatar" loading="lazy" />`
        : `<span class="dt-avatar dt-avatar--initials">${escapeHtml(initialsOf(data))}</span>`;

      return `<div class="dt-person">${avatar}<div class="dt-person__text"><span class="dt-person__name">${escapeHtml(data)}</span><span class="dt-person__email">${escapeHtml(row.email || "")}</span></div></div>`;
    }
  },
  {
    data: "position",
    title: "Position",
    responsivePriority: 3,
    render: (data, type) => (type === "display" ? (data ? escapeHtml(data) : DASH) : data || "")
  },
  {
    data: "employeeCategory",
    title: "Category",
    className: "dt-nowrap",
    responsivePriority: 5,
    render: (data, type) => {
      const label = CATEGORY_LABELS[data] || "";
      if (type !== "display") return label;
      return label ? `<span class="${CATEGORY_BADGE[data]}">${escapeHtml(label)}</span>` : DASH;
    }
  },
  {
    data: "shiftSchedule",
    title: "Schedule",
    className: "dt-nowrap",
    responsivePriority: 7,
    render: (data, type, row) => {
      const text = [data, row.flexiTime ? "Flexi-time" : ""].filter(Boolean).join(" · ");
      if (type !== "display") return text;
      if (!data && !row.flexiTime) return DASH;
      return `${data ? escapeHtml(data) : ""}${row.flexiTime ? ' <span class="dt-badge dt-badge--primary">Flexi</span>' : ""}`;
    }
  },
  {
    data: "contactNumber",
    title: "Contact No.",
    className: "dt-nowrap",
    responsivePriority: 8,
    render: (data, type) => (type === "display" ? (data ? escapeHtml(data) : DASH) : data || "")
  },
  {
    data: "role",
    title: "Role",
    className: "dt-nowrap",
    responsivePriority: 6,
    render: (data, type) => {
      const label = ROLE_LABELS[String(data || "").toLowerCase()] || data || "";
      return type === "display" ? `<span class="dt-badge dt-badge--neutral">${escapeHtml(label)}</span>` : label;
    }
  },
  {
    data: null,
    title: "Status",
    className: "dt-nowrap",
    responsivePriority: 2,
    render: (data, type, row) => {
      const status = row.isBanned ? "Banned" : row.verified ? "Active" : "Unverified";
      if (type !== "display") return status;
      const variant = row.isBanned ? "danger" : row.verified ? "success" : "warning";
      return `<span class="dt-status dt-status--${variant}"><span class="dt-status__dot"></span>${status}</span>`;
    }
  }
];

const exportOptions = {
  columns: [0, 1, 2, 3, 4, 5, 6, 7, 8],
  orthogonal: "export"
};

export default function EmployeeDirectory() {
  const navigate = useNavigate();
  const location = useLocation();
  const API = import.meta.env.VITE_API_URL;
  const authUser = getAuthUserFromToken();
  const role = authUser?.role || "admin";
  const navItems = getSidebarNavigation(role);

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");

    if (savedTheme) {
      return savedTheme === "dark";
    }

    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [employees, setEmployees] = useState([]);
  const [selectedDepartment, setSelectedDepartment] = useState(ALL_DEPARTMENTS);
  const [groupByDepartment, setGroupByDepartment] = useState(true);

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  const loadEmployees = useCallback(async ({ initial = false } = {}) => {
    const token = getAuthToken();

    if (!token) {
      navigate("/");
      return;
    }

    setError("");

    if (!initial) {
      setRefreshing(true);
    }

    try {
      const request = fetch(`${API}/api/admin/employees`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const [res] = await Promise.all([request, initial ? wait(getNetworkBasedSkeletonDelay()) : null]);
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.message || data.error || "Failed to load employees.");
        return;
      }

      const rows = (Array.isArray(data.employees) ? data.employees : []).map((employee) => ({
        ...employee,
        departmentLabel: formatDepartmentLabel(employee.department)
      }));

      setEmployees(rows);
    } catch {
      setError("Connection error while loading employees.");
    } finally {
      setPageLoading(false);
      setRefreshing(false);
    }
  }, [API, navigate]);

  useEffect(() => {
    loadEmployees({ initial: true });
  }, [loadEmployees]);

  const departments = useMemo(() => {
    const counts = new Map();

    employees.forEach((employee) => {
      counts.set(employee.departmentLabel, (counts.get(employee.departmentLabel) || 0) + 1);
    });

    return [...counts.entries()]
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => {
        if (a.label === UNASSIGNED_DEPARTMENT_LABEL) return 1;
        if (b.label === UNASSIGNED_DEPARTMENT_LABEL) return -1;
        return a.label.localeCompare(b.label);
      });
  }, [employees]);

  const tableData = useMemo(
    () => (selectedDepartment === ALL_DEPARTMENTS ? employees : employees.filter((employee) => employee.departmentLabel === selectedDepartment)),
    [employees, selectedDepartment]
  );

  const stats = useMemo(() => ({
    total: employees.length,
    departments: departments.filter((department) => department.label !== UNASSIGNED_DEPARTMENT_LABEL).length,
    active: employees.filter((employee) => employee.verified && !employee.isBanned).length,
    regular: employees.filter((employee) => employee.employeeCategory === "regular").length
  }), [employees, departments]);

  // Export title follows the department filter (read at export time).
  const selectedDepartmentRef = useRef(selectedDepartment);

  useEffect(() => {
    selectedDepartmentRef.current = selectedDepartment;
  }, [selectedDepartment]);

  const tableOptions = useMemo(() => {
    const title = () =>
      selectedDepartmentRef.current === ALL_DEPARTMENTS
        ? "Employee Directory"
        : `Employee Directory - ${selectedDepartmentRef.current}`;

    return {
      pageLength: 25,
      lengthMenu: [10, 25, 50, 100, { label: "All", value: -1 }],
      order: [[2, "asc"]],
      ...(groupByDepartment ? { orderFixed: { pre: [[0, "asc"]] } } : {}),
      rowGroup: groupByDepartment
        ? {
            dataSrc: "departmentLabel",
            startRender: (rows, group) => {
              const count = rows.count();
              return `<span class="dtrg-title">${escapeHtml(group)}</span><span class="dtrg-count">${count} employee${count === 1 ? "" : "s"}</span>`;
            }
          }
        : false,
      autoWidth: false,
      responsive: true,
      orderClasses: false,
      language: {
        search: "",
        searchPlaceholder: "Search employees…",
        lengthMenu: "Show _MENU_",
        info: "Showing _START_ to _END_ of _TOTAL_ employees",
        infoEmpty: "No employees to show",
        infoFiltered: "(filtered from _MAX_)",
        emptyTable: "No employees found.",
        zeroRecords: "No matching employees found."
      },
      layout: {
        topStart: {
          buttons: [
            { extend: "copyHtml5", text: "Copy", exportOptions, title },
            { extend: "csvHtml5", text: "CSV", exportOptions, title, filename: "employee-directory" },
            { extend: "excelHtml5", text: "Excel", exportOptions, title, filename: "employee-directory" },
            { extend: "print", text: "Print", exportOptions, title },
            { extend: "colvis", text: "Columns", columns: ":not(:first-child)" }
          ]
        },
        topEnd: "search",
        bottomStart: ["pageLength", "info"],
        bottomEnd: "paging"
      }
    };
  }, [groupByDepartment]);

  const handleLogout = () => {
    clearAuthSession();
    navigate("/");
  };

  if (pageLoading) {
    return <PageSkeleton dark={isDarkMode} type="dashboard" />;
  }

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const cardClass = isDarkMode ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-white";

  const renderNav = (onNavigate) => (
    <nav className="ui-nav space-y-2">
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive = location.pathname === item.to;

        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={`ui-nav-link ${isActive ? "is-active" : ""} group flex items-center gap-3 rounded-xl border px-3 py-3 transition-all ${
              isActive
                ? "border-green-600 bg-green-600 text-white shadow-lg shadow-green-600/20"
                : isDarkMode
                  ? "border-slate-800 bg-slate-800/40 text-slate-200 hover:border-slate-700 hover:bg-slate-800"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:border-green-200 hover:bg-green-50"
            }`}
          >
            <span className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
              isActive ? "bg-white/20" : isDarkMode ? "bg-slate-700 text-slate-200" : "bg-white text-slate-600 group-hover:bg-green-100"
            }`}>
              <Icon className="w-4 h-4" />
            </span>
            <span className="text-sm font-medium">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  const logoutButton = (
    <button
      type="button"
      onClick={handleLogout}
      className="w-full mt-4 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-medium transition-colors"
    >
      <LogOut className="w-4 h-4" />
      Logout
    </button>
  );

  const brandHeaderClass = `px-5 py-6 border-b ${isDarkMode ? "border-slate-800 bg-gradient-to-br from-green-950 to-slate-900" : "border-slate-200 bg-gradient-to-br from-green-50 via-white to-amber-50"}`;

  const statCards = [
    { label: "Total employees", value: stats.total, icon: Users, tone: isDarkMode ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-600" },
    { label: "Departments", value: stats.departments, icon: Building2, tone: isDarkMode ? "bg-blue-500/15 text-blue-300" : "bg-blue-50 text-blue-600" },
    { label: "Active accounts", value: stats.active, icon: UserCheck, tone: isDarkMode ? "bg-green-500/15 text-green-300" : "bg-green-50 text-green-600" },
    { label: "Regular employees", value: stats.regular, icon: Contact, tone: isDarkMode ? "bg-amber-500/15 text-amber-300" : "bg-amber-50 text-amber-600" }
  ];

  const chipClass = (active) =>
    `inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
      active
        ? "border-emerald-600 bg-emerald-600 text-white"
        : isDarkMode
          ? "border-slate-600 bg-slate-700/60 text-slate-200 hover:bg-slate-700"
          : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50"
    }`;

  const chipCountClass = (active) =>
    `rounded-full px-1.5 text-xs ${active ? "bg-white/20" : isDarkMode ? "bg-slate-600 text-slate-200" : "bg-slate-100 text-slate-600"}`;

  return (
    <div className={`ui-shell ${isDarkMode ? "ui-dark" : ""} min-h-screen p-3 md:p-4 ${isDarkMode ? "bg-slate-950" : "bg-slate-100"}`}>
      {isSidebarOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setIsSidebarOpen(false)}></div>
          <aside className={`ui-sidebar absolute left-0 top-0 h-full w-80 overflow-y-auto border-r shadow-2xl ${isDarkMode ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"}`}>
            <div className={brandHeaderClass}>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1"><SidebarBranding dark={isDarkMode} /></div>
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(false)}
                  aria-label="Close navigation"
                  className={`rounded-lg border p-1.5 ${isDarkMode ? "border-slate-600 text-slate-200" : "border-slate-300 text-slate-700"}`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="p-4">
              {renderNav(() => setIsSidebarOpen(false))}
              {logoutButton}
            </div>
          </aside>
        </div>
      )}

      <div className="ui-layout max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-[288px_minmax(0,1fr)] gap-4 items-start">
        <aside className={`ui-sidebar sticky top-4 hidden h-[calc(100vh-2rem)] max-h-[calc(100vh-2rem)] self-start overflow-y-auto rounded-3xl border shadow-sm md:block ${isDarkMode ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"}`}>
          <div className={brandHeaderClass}>
            <SidebarBranding dark={isDarkMode} />
          </div>
          <div className="p-4">
            {renderNav()}
            {logoutButton}
          </div>
        </aside>

        <main className={`ui-main min-w-0 rounded-2xl border shadow-sm overflow-hidden ${cardClass}`}>
          <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 md:px-6 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                aria-label="Open navigation menu"
                className={`inline-flex items-center justify-center rounded-lg border p-2 md:hidden ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200" : "border-slate-300 bg-white text-slate-700"}`}
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${isDarkMode ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-600"}`}>
                <Contact className="h-5 w-5" />
              </div>
              <div>
                <h1 className={`text-xl md:text-2xl font-bold ${strong}`}>Employee Directory</h1>
                <p className={`text-sm ${muted}`}>All employees, organised by department.</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => loadEmployees()}
                disabled={refreshing}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors disabled:opacity-60 ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200 hover:bg-slate-600" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => setIsDarkMode((prev) => !prev)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200 hover:bg-slate-600" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
              >
                {isDarkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                {isDarkMode ? "Light" : "Dark"}
              </button>
            </div>
          </div>

          <div className="space-y-5 p-5 md:p-6">
            {error && (
              <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`} role="alert">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                {error}
              </div>
            )}

            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {statCards.map((card) => {
                const Icon = card.icon;
                return (
                  <div key={card.label} className={`flex items-center gap-3 rounded-xl border p-4 ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-slate-50"}`}>
                    <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${card.tone}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <p className={`text-xs ${muted}`}>{card.label}</p>
                      <p className={`text-xl font-bold ${strong}`}>{card.value}</p>
                    </div>
                  </div>
                );
              })}
            </section>

            <section className={`rounded-xl border p-4 ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-slate-50"}`}>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <p className={`text-sm font-semibold ${strong}`}>Filter by department</p>
                <label className={`inline-flex cursor-pointer select-none items-center gap-2 text-sm ${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>
                  <Layers className="h-4 w-4" />
                  Group rows by department
                  <span className="relative inline-flex items-center">
                    <input
                      type="checkbox"
                      className="peer sr-only"
                      checked={groupByDepartment}
                      onChange={(event) => setGroupByDepartment(event.target.checked)}
                    />
                    <span className={`h-5 w-9 rounded-full transition-colors peer-checked:bg-emerald-600 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500 ${isDarkMode ? "bg-slate-600" : "bg-slate-300"}`}></span>
                    <span className="absolute left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4"></span>
                  </span>
                </label>
              </div>
              <div className="flex flex-wrap gap-2" role="tablist" aria-label="Departments">
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedDepartment === ALL_DEPARTMENTS}
                  onClick={() => setSelectedDepartment(ALL_DEPARTMENTS)}
                  className={chipClass(selectedDepartment === ALL_DEPARTMENTS)}
                >
                  All departments
                  <span className={chipCountClass(selectedDepartment === ALL_DEPARTMENTS)}>{employees.length}</span>
                </button>
                {departments.map((department) => {
                  const active = selectedDepartment === department.label;
                  return (
                    <button
                      key={department.label}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSelectedDepartment(department.label)}
                      className={chipClass(active)}
                    >
                      {department.label}
                      <span className={chipCountClass(active)}>{department.count}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className={`employee-dt rounded-xl border p-3 md:p-4 ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-white"}`}>
              <DataTable
                key={groupByDepartment ? "grouped" : "flat"}
                data={tableData}
                columns={columns}
                options={tableOptions}
                className="display compact-rows"
              />
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
