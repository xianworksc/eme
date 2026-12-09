import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  BadgeCheck,
  Banknote,
  Building2,
  CheckCircle2,
  Contact,
  Layers,
  RefreshCw,
  Upload,
  UserCheck,
  UserPlus,
  Users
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
import AppShell from "../components/AppShell";
import SalaryGradeModal from "../components/SalaryGradeModal";
import OfficialTimeModal from "../components/OfficialTimeModal";
import AddEmployeeModal from "../components/AddEmployeeModal";
import { getAuthToken } from "../utils/authSession";
import { fetchSalarySchedule, formatEffectiveDate, formatPeso } from "../utils/salaryGrades";
import { getNetworkBasedSkeletonDelay, wait } from "../utils/networkSkeleton";
import { formatDepartmentLabel, UNASSIGNED_DEPARTMENT_LABEL } from "../utils/departments";
import {
  ARRANGEMENT_LABELS,
  FALLBACK_PRESETS,
  SOURCE_LABELS,
  describeTimes,
  fetchOfficialTimeSettings,
  formatDays,
  formatHours,
  requiredMinutesPerDay,
  saveEmployeeOfficialTime
} from "../utils/officialTime";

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
    data: "CompleteName",
    title: "Employee",
    responsivePriority: 1,
    render: (data, type, row) => {
      if (type === "sort" || type === "type") return String(data || "").toLowerCase();
      if (type !== "display") return type === "filter" ? `${data || ""} ${row.email || ""}` : data || "";

      const avatar = row.profilePictureUrl
        ? `<img src="${escapeHtml(row.profilePictureUrl)}" alt="" class="dt-avatar" loading="lazy" />`
        : `<span class="dt-avatar dt-avatar--initials">${escapeHtml(initialsOf(data))}</span>`;

      // Clicking the name opens the employee's official time (delegated click on data-ot-edit).
      return `<div class="dt-person">${avatar}<div class="dt-person__text"><button type="button" class="dt-person__name dt-person__link" data-ot-edit="${escapeHtml(row.id)}" title="Edit the official time of ${escapeHtml(data)}">${escapeHtml(data)}</button><span class="dt-person__email">${escapeHtml(row.email || "")}</span></div></div>`;
    }
  },
  {
    data: "departmentLabel",
    title: "Department",
    name: "department",
    className: "dt-left",
    responsivePriority: 2,
    render: (data, type) => {
      if (type !== "display") return data || "";
      return data === UNASSIGNED_DEPARTMENT_LABEL ? `<span class="dt-muted">${escapeHtml(data)}</span>` : `<span class="dt-dept">${escapeHtml(data)}</span>`;
    }
  },
  {
    data: "employeeBiometricId",
    title: "Employee ID",
    type: "string",
    className: "dt-nowrap dt-left",
    responsivePriority: 5,
    render: (data, type) => {
      if (type !== "display") return data || "";
      return data ? `<span class="dt-mono">${escapeHtml(data)}</span>` : '<span class="dt-muted">Not set</span>';
    }
  },
  {
    data: "position",
    title: "Position",
    responsivePriority: 4,
    render: (data, type) => (type === "display" ? (data ? escapeHtml(data) : DASH) : data || "")
  },
  {
    data: "employeeCategory",
    title: "Category",
    className: "dt-nowrap",
    responsivePriority: 6,
    render: (data, type) => {
      const label = CATEGORY_LABELS[data] || "";
      if (type !== "display") return label;
      return label ? `<span class="${CATEGORY_BADGE[data]}">${escapeHtml(label)}</span>` : DASH;
    }
  },
  {
    data: "salaryGrade",
    title: "Salary Grade",
    className: "dt-nowrap dt-left",
    responsivePriority: 2,
    render: (data, type, row) => {
      // Sort by grade then step; unassigned rows sort first.
      if (type === "sort" || type === "type") return data ? data * 10 + (row.salaryStep || 0) : 0;
      const label = row.salaryGradeLabel || "";
      if (type === "export") return label ? `${label} (${formatPeso(row.monthlySalary)})` : "";
      if (type !== "display") return label ? `${label} SG${data} ${row.monthlySalary || ""}` : "";
      if (!label) return '<span class="dt-badge dt-badge--neutral">Not assigned</span>';
      return `<div class="dt-sg"><span class="dt-sg__label">SG-${escapeHtml(data)} <span class="dt-sg__step">Step ${escapeHtml(row.salaryStep)}</span></span><span class="dt-sg__amount">${escapeHtml(formatPeso(row.monthlySalary))}/mo</span></div>`;
    }
  },
  {
    data: "officialTime",
    title: "Official Time",
    className: "dt-nowrap dt-left",
    responsivePriority: 6,
    render: (data, type) => {
      if (!data) return type === "display" ? DASH : "";
      const days = formatDays(data.workDays);
      const times = describeTimes(data);
      const text = `${days}, ${times} (${formatHours(requiredMinutesPerDay(data))} hrs/day)`;
      if (type === "sort" || type === "type") return `${data.workDays.length}-${data.timeIn}`;
      if (type !== "display") return `${text}${data.source === "employee" ? " (personal)" : ""}`;
      const tags = [
        data.arrangement === "compressed" || data.arrangement === "flexitime"
          ? `<span class="dt-badge dt-badge--${data.arrangement === "compressed" ? "success" : "info"}">${escapeHtml(ARRANGEMENT_LABELS[data.arrangement])}</span>`
          : "",
        `<span class="dt-ot__source dt-ot__source--${escapeHtml(data.source)}">${escapeHtml(SOURCE_LABELS[data.source] || "")}</span>`
      ].join("");
      return `<div class="dt-ot"><span class="dt-ot__days">${escapeHtml(days)} ${tags}</span><span class="dt-ot__hours">${escapeHtml(times)} · ${escapeHtml(formatHours(requiredMinutesPerDay(data)))}h/day${Array.isArray(data.days) ? " avg" : ""}</span></div>`;
    }
  },
  {
    data: "contactNumber",
    title: "Contact No.",
    className: "dt-nowrap",
    responsivePriority: 9,
    render: (data, type) => (type === "display" ? (data ? escapeHtml(data) : DASH) : data || "")
  },
  {
    data: "role",
    title: "Role",
    className: "dt-nowrap",
    responsivePriority: 7,
    render: (data, type) => {
      const label = ROLE_LABELS[String(data || "").toLowerCase()] || data || "";
      return type === "display" ? `<span class="dt-badge dt-badge--neutral">${escapeHtml(label)}</span>` : label;
    }
  },
  {
    data: null,
    title: "Status",
    className: "dt-nowrap",
    responsivePriority: 3,
    render: (data, type, row) => {
      const status = row.isBanned ? "Banned" : row.verified ? "Active" : "Unverified";
      if (type !== "display") return status;
      const variant = row.isBanned ? "danger" : row.verified ? "success" : "warning";
      return `<span class="dt-status dt-status--${variant}"><span class="dt-status__dot"></span>${status}</span>`;
    }
  },
  {
    data: null,
    title: "",
    name: "actions",
    orderable: false,
    searchable: false,
    className: "dt-nowrap dt-actions-cell",
    responsivePriority: 1,
    // Click is handled by event delegation on the table wrapper.
    render: (data, type, row) =>
      type === "display"
        ? `<span class="dt-action-group"><button type="button" class="dt-action-btn" data-ot-edit="${escapeHtml(row.id)}" title="Set official time for ${escapeHtml(row.CompleteName)}">Official time</button><button type="button" class="dt-action-btn" data-sg-edit="${escapeHtml(row.id)}" title="Set salary grade for ${escapeHtml(row.CompleteName)}">${row.salaryGrade ? "Edit SG" : "Set SG"}</button></span>`
        : ""
  }
];

const exportOptions = {
  columns: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  orthogonal: "export"
};

export default function EmployeeDirectory() {
  const navigate = useNavigate();
  const API = import.meta.env.VITE_API_URL;

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");

    if (savedTheme) {
      return savedTheme === "dark";
    }

    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [pageLoading, setPageLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [employees, setEmployees] = useState([]);
  const [selectedDepartment, setSelectedDepartment] = useState(ALL_DEPARTMENTS);
  const [groupByDepartment, setGroupByDepartment] = useState(false);
  const [onlyWithoutGrade, setOnlyWithoutGrade] = useState(false);
  const [salarySchedule, setSalarySchedule] = useState(null);
  const [editingEmployee, setEditingEmployee] = useState(null);
  const [officialTimeSettings, setOfficialTimeSettings] = useState(null);
  const [editingOfficialTime, setEditingOfficialTime] = useState(null);
  const [showAddEmployee, setShowAddEmployee] = useState(false);

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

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
      const scheduleRequest = fetchSalarySchedule(API).catch(() => null);
      const officialTimeRequest = fetchOfficialTimeSettings(API).catch(() => null);
      const [res, schedule, officialTime] = await Promise.all([
        request,
        scheduleRequest,
        officialTimeRequest,
        initial ? wait(getNetworkBasedSkeletonDelay()) : null
      ]);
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
      if (schedule) setSalarySchedule(schedule);
      if (officialTime) setOfficialTimeSettings(officialTime);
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
    () =>
      employees.filter(
        (employee) =>
          (selectedDepartment === ALL_DEPARTMENTS || employee.departmentLabel === selectedDepartment) &&
          (!onlyWithoutGrade || !employee.salaryGrade)
      ),
    [employees, selectedDepartment, onlyWithoutGrade]
  );

  const stats = useMemo(() => ({
    total: employees.length,
    departments: departments.filter((department) => department.label !== UNASSIGNED_DEPARTMENT_LABEL).length,
    active: employees.filter((employee) => employee.verified && !employee.isBanned).length,
    regular: employees.filter((employee) => employee.employeeCategory === "regular").length,
    graded: employees.filter((employee) => employee.salaryGrade).length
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
      // A–Z by employee name (grouped under each department when that is on).
      order: [[0, "asc"]],
      ...(groupByDepartment ? { orderFixed: { pre: [[1, "asc"]] } } : {}),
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
            { extend: "colvis", text: "Columns", columns: ":not(:first-child):not(:last-child)" }
          ]
        },
        topEnd: "search",
        bottomStart: ["pageLength", "info"],
        bottomEnd: "paging"
      }
    };
  }, [groupByDepartment]);

  // Delegated click handler for the "Set SG" buttons rendered by DataTables
  // (works for Responsive child rows too).
  const handleTableClick = (event) => {
    const officialTimeButton = event.target.closest("[data-ot-edit]");
    if (officialTimeButton) {
      const employee = employees.find((item) => String(item.id) === officialTimeButton.getAttribute("data-ot-edit"));
      if (employee) setEditingOfficialTime(employee);
      return;
    }
    const button = event.target.closest("[data-sg-edit]");
    if (!button) return;
    const employee = employees.find((item) => String(item.id) === button.getAttribute("data-sg-edit"));
    if (employee) setEditingEmployee(employee);
  };

  // The schedule an employee falls back to without a personal one.
  const inheritedOfficialTime = (employee) => {
    const office = officialTimeSettings?.offices?.[String(employee?.department || "").trim().toLowerCase()];
    return office
      ? { schedule: office, label: `Follow the ${formatDepartmentLabel(employee.department)} schedule` }
      : { schedule: officialTimeSettings?.default || FALLBACK_PRESETS.standard, label: "Follow the default official time" };
  };

  const saveOfficialTime = async (schedule) => {
    const employee = editingOfficialTime;
    const result = await saveEmployeeOfficialTime(API, employee.id, schedule);
    setEmployees((current) =>
      current.map((item) => (item.id === employee.id ? { ...item, officialTime: result.user.officialTime } : item))
    );
    setEditingOfficialTime(null);
    setNotice(result.message);
  };

  const handleSalaryGradeSaved = (result) => {
    const salary = result?.salary || null;
    const userId = result?.user?.id;

    setEmployees((current) =>
      current.map((employee) =>
        employee.id === userId
          ? {
              ...employee,
              salaryGrade: salary?.salaryGrade ?? null,
              salaryStep: salary?.salaryStep ?? null,
              salaryGradeLabel: salary?.label ?? null,
              monthlySalary: salary?.monthlySalary ?? null,
              salaryTranche: salary?.tranche ?? null,
              salaryGradeUpdatedAt: result?.user?.salaryGradeUpdatedAt ?? null
            }
          : employee
      )
    );
    setEditingEmployee(null);
    setNotice(result?.message || "Salary grade saved.");
  };

  if (pageLoading) {
    return <PageSkeleton dark={isDarkMode} type="dashboard" />;
  }

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const scheduleMeta = salarySchedule?.schedule;
  const adoptionRate = Number(scheduleMeta?.adoptionRate ?? 100);

  const statCards = [
    { label: "Total employees", value: stats.total, icon: Users, tone: isDarkMode ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-600" },
    { label: "Departments", value: stats.departments, icon: Building2, tone: isDarkMode ? "bg-blue-500/15 text-blue-300" : "bg-blue-50 text-blue-600" },
    { label: "Active accounts", value: stats.active, icon: UserCheck, tone: isDarkMode ? "bg-green-500/15 text-green-300" : "bg-green-50 text-green-600" },
    { label: "Regular employees", value: stats.regular, icon: Contact, tone: isDarkMode ? "bg-amber-500/15 text-amber-300" : "bg-amber-50 text-amber-600" },
    { label: "With salary grade", value: `${stats.graded}/${stats.total}`, icon: Banknote, tone: isDarkMode ? "bg-violet-500/15 text-violet-300" : "bg-violet-50 text-violet-600" }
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

  const toggle = (checked, onChange, label, icon) => (
    <label className={`inline-flex cursor-pointer select-none items-center gap-2 text-sm ${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>
      {icon}
      {label}
      <span className="relative inline-flex items-center">
        <input type="checkbox" className="peer sr-only" checked={checked} onChange={(event) => onChange(event.target.checked)} />
        <span className={`h-5 w-9 rounded-full transition-colors peer-checked:bg-emerald-600 peer-focus-visible:ring-2 peer-focus-visible:ring-emerald-500 ${isDarkMode ? "bg-slate-600" : "bg-slate-300"}`}></span>
        <span className="absolute left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4"></span>
      </span>
    </label>
  );

  return (
    <AppShell
      isDarkMode={isDarkMode}
      onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      title="Employee Directory"
      subtitle="Every employee and their login account, organised by department."
      icon={Contact}
      headerActions={(
        <>
          <button
            type="button"
            onClick={() => loadEmployees()}
            disabled={refreshing}
            aria-label="Refresh"
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors disabled:opacity-60 ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200 hover:bg-slate-600" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <Link
            to="/employees/import"
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200 hover:bg-slate-600" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
          >
            <Upload className="h-4 w-4" />
            <span className="hidden sm:inline">Batch upload</span>
          </Link>
          <button
            type="button"
            onClick={() => setShowAddEmployee(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
          >
            <UserPlus className="h-4 w-4" />
            Add employee
          </button>
        </>
      )}
      overlay={showAddEmployee ? (
        <AddEmployeeModal
          API={API}
          isDarkMode={isDarkMode}
          onClose={() => setShowAddEmployee(false)}
          onCreated={() => loadEmployees()}
        />
      ) : editingOfficialTime ? (
        <OfficialTimeModal
          title="Set official time"
          subtitle={[editingOfficialTime.CompleteName, editingOfficialTime.position, editingOfficialTime.departmentLabel].filter(Boolean).join(" · ")}
          current={editingOfficialTime.officialTime}
          inherited={inheritedOfficialTime(editingOfficialTime).schedule}
          inheritLabel={inheritedOfficialTime(editingOfficialTime).label}
          hasOverride={editingOfficialTime.officialTime?.source === "employee"}
          presets={officialTimeSettings?.presets}
          isDarkMode={isDarkMode}
          onClose={() => setEditingOfficialTime(null)}
          onSave={saveOfficialTime}
          footnote="Attendance summaries, the CSC Form 48 undertime columns and payroll (absences, Job Order days) all use this schedule."
        />
      ) : editingEmployee && scheduleMeta ? (
        <SalaryGradeModal
          API={API}
          employee={editingEmployee}
          schedule={scheduleMeta}
          isDarkMode={isDarkMode}
          onClose={() => setEditingEmployee(null)}
          onSaved={handleSalaryGradeSaved}
        />
      ) : null}
    >
      <div className="space-y-5 p-5 md:p-6">
        {error && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`} role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {notice && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`} role="status">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            {notice}
          </div>
        )}

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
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

        {scheduleMeta && (
          <section className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${isDarkMode ? "border-violet-500/30 bg-violet-500/10 text-violet-100" : "border-violet-200 bg-violet-50 text-violet-900"}`}>
            <p className="flex items-center gap-2">
              <Banknote className="h-4 w-4 shrink-0" />
              <span>
                Salary grades are priced from the <strong>{scheduleMeta.label}</strong> ({scheduleMeta.legalBasis}), effective {formatEffectiveDate(scheduleMeta.effectiveDate)}
                {adoptionRate < 100 ? <> at <strong>{adoptionRate}%</strong></> : null}. Payroll uses the employee&apos;s grade and step automatically.
              </span>
            </p>
            <Link to="/salary-grades" className="font-semibold underline-offset-2 hover:underline">
              View salary schedule →
            </Link>
          </section>
        )}

        <section className={`rounded-xl border p-4 ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-slate-50"}`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className={`text-sm font-semibold ${strong}`}>Filter by department</p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {toggle(onlyWithoutGrade, setOnlyWithoutGrade, "No salary grade yet", <BadgeCheck className="h-4 w-4" />)}
              {toggle(groupByDepartment, setGroupByDepartment, "Group rows by department", <Layers className="h-4 w-4" />)}
            </div>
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

        <section
          className={`employee-dt rounded-xl border p-3 md:p-4 ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-white"}`}
          onClick={handleTableClick}
        >
          <DataTable
            key={groupByDepartment ? "grouped" : "flat"}
            data={tableData}
            columns={columns}
            options={tableOptions}
            className="display compact-rows"
          />
        </section>
      </div>
    </AppShell>
  );
}
