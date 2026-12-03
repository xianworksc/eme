import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Users,
  LogOut,
  UserCircle,
  LayoutDashboard,
  Menu,
  X,
  ShieldBan,
  ShieldCheck,
  BadgeCheck,
  Fingerprint,
  Loader,
  Upload,
  Download,
  FileSpreadsheet,
  BarChart3,
  Wallet,
  Clock3,
  Check,
  Landmark
} from "lucide-react";
import PageSkeleton from "../components/PageSkeleton";
import { getSidebarNavigation } from "../components/sidebarNavigation";
import { clearAuthSession, getAuthToken, getAuthUserFromToken } from "../utils/authSession";
import { getNetworkBasedSkeletonDelay } from "../utils/networkSkeleton";

const OFFICE_OPTIONS = [
  { value: "all", label: "All Offices" },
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

const OFFICE_LABEL_MAP = OFFICE_OPTIONS.reduce((accumulator, office) => {
  if (office.value !== "all") {
    accumulator[office.value] = office.label;
  }

  return accumulator;
}, {});

const formatOfficeLabel = (value) => {
  const normalized = String(value || "").trim().toLowerCase();

  if (normalized === "mayors office") {
    return "Mayor's Office";
  }

  if (OFFICE_LABEL_MAP[normalized]) {
    return OFFICE_LABEL_MAP[normalized];
  }

  return String(value || "").toUpperCase();
};

const escapeCsvValue = (value) => {
  let text = String(value ?? "");
  const firstNonWhitespace = text.trimStart().charAt(0);

  if (["=", "+", "-", "@"].includes(firstNonWhitespace)) {
    text = `'${text}`;
  }

  return `"${text.replace(/"/g, '""')}"`;
};

export default function AdminUsers() {
  const navigate = useNavigate();
  const location = useLocation();
  const API = import.meta.env.VITE_API_URL;
  const token = getAuthToken();

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");

    if (savedTheme) {
      return savedTheme === "dark";
    }

    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [users, setUsers] = useState([]);
  const [error, setError] = useState("");
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [biometricDialogUser, setBiometricDialogUser] = useState(null);
  const [biometricIdInput, setBiometricIdInput] = useState("");
  const [importFile, setImportFile] = useState(null);
  const [importingCsv, setImportingCsv] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importSummary, setImportSummary] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [campusFilter, setCampusFilter] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const authUser = getAuthUserFromToken();
  const role = authUser?.role || "staff";
  const adminEmail = authUser?.email || "admin@minsu.edu.ph";

  const navItems = getSidebarNavigation(role);

  const filteredUsers = useMemo(() => {
    const normalizedSearch = String(searchTerm || "").trim().toLowerCase();

    return users.filter((user) => {
      const userCampus = String(user.campus || "").trim().toLowerCase();
      const userName = String(user.CompleteName || "").trim().toLowerCase();

      // Exclude Cabrera and Xian
      if (userName.includes("cabrera") || userName.includes("xian")) {
        return false;
      }

      if (campusFilter !== "all" && userCampus !== campusFilter) {
        return false;
      }

      if (!normalizedSearch) {
        return true;
      }

      const textTargets = [
        user.CompleteName,
        user.email,
        user.employeeBiometricId,
        user.role,
        user.campus,
        user.college
      ]
        .map((value) => String(value || "").toLowerCase())
        .join(" ");

      return textTargets.includes(normalizedSearch);
    });
  }, [users, campusFilter, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / rowsPerPage));

  const paginatedUsers = useMemo(() => {
    const start = (currentPage - 1) * rowsPerPage;
    return filteredUsers.slice(start, start + rowsPerPage);
  }, [filteredUsers, currentPage, rowsPerPage]);

  const fetchUsers = async () => {
    if (!token) {
      navigate("/");
      return;
    }

    setLoadingUsers(true);
    setError("");

    try {
      const res = await fetch(`${API}/api/admin/users`, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.message || data.error || "Failed to load users.");
        return;
      }

      setUsers(data.users || []);
    } catch {
      setError("Connection error while loading users.");
    } finally {
      setLoadingUsers(false);
    }
  };

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  useEffect(() => {
    const delay = getNetworkBasedSkeletonDelay();
    const timer = setTimeout(() => {
      setPageLoading(false);
    }, delay);

    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    fetchUsers();
  }, []);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, campusFilter, rowsPerPage]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const handleLogout = () => {
    clearAuthSession();
    navigate("/");
  };

  const runUserAction = async (userId, endpoint, body) => {
    if (!token) {
      navigate("/");
      return false;
    }

    setActionLoadingId(userId);
    setError("");

    try {
      const res = await fetch(`${API}/api/admin/users/${userId}/${endpoint}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: body ? JSON.stringify(body) : undefined
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.message || data.error || "Action failed.");
        return false;
      }

      await fetchUsers();
      return true;
    } catch {
      setError("Connection error while processing action.");
      return false;
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleBanToggle = async (user) => {
    if (user.isBanned) {
      await runUserAction(user.id, "unban");
      return;
    }

    const reason = window.prompt("Ban reason (optional):", "Policy violation");
    await runUserAction(user.id, "ban", { reason: reason || "No reason provided." });
  };

  const handleSetBiometricId = async (user) => {
    setError("");
    setBiometricDialogUser(user);
    setBiometricIdInput(String(user.employeeBiometricId || ""));
  };

  const handleSaveBiometricId = async (event) => {
    event.preventDefault();
    if (!biometricDialogUser || !biometricIdInput.trim()) return;

    const saved = await runUserAction(biometricDialogUser.id, "biometric-id", {
      employeeBiometricId: biometricIdInput.trim()
    });
    if (saved) {
      setBiometricDialogUser(null);
      setBiometricIdInput("");
    }
  };

  const handleImportUsers = async (event) => {
    event.preventDefault();
    setError("");
    setImportSummary(null);

    if (!importFile) {
      setError("Please choose a CSV file first.");
      return;
    }

    setImportingCsv(true);
    setImportProgress(0);

    try {
      const formData = new FormData();
      formData.append("usersCsvFile", importFile);

      const response = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", `${API}/api/admin/users/import-csv`);
        xhr.setRequestHeader("Authorization", `Bearer ${token}`);

        xhr.upload.onprogress = (progressEvent) => {
          if (!progressEvent.lengthComputable) {
            return;
          }

          const percent = Math.round((progressEvent.loaded / progressEvent.total) * 100);
          setImportProgress(Math.min(100, Math.max(0, percent)));
        };

        xhr.onload = () => {
          let data = {};

          try {
            data = xhr.responseText ? JSON.parse(xhr.responseText) : {};
          } catch {
            data = {};
          }

          resolve({
            ok: xhr.status >= 200 && xhr.status < 300,
            data
          });
        };

        xhr.onerror = () => reject(new Error("network_error"));
        xhr.send(formData);
      });

      const data = response.data || {};

      if (!response.ok) {
        setError(data.message || data.error || "Failed to import users.");
        return;
      }

      setImportProgress(100);
      setImportSummary({
        createdCount: Number(data.createdCount) || 0,
        alreadyExistsCount: Number(data.alreadyExistsCount) || 0,
        skippedCount: Number(data.skippedCount) || 0,
        missingBiometricIdRows: Number(data.missingBiometricIdRows) || 0,
        duplicateBiometricIds: Array.isArray(data.duplicateBiometricIds) ? data.duplicateBiometricIds : [],
        invalidCampusBiometricIds: Array.isArray(data.invalidCampusBiometricIds) ? data.invalidCampusBiometricIds : [],
        campusMismatchBiometricIds: Array.isArray(data.campusMismatchBiometricIds) ? data.campusMismatchBiometricIds : [],
        importedUsers: Array.isArray(data.importedUsers) ? data.importedUsers : []
      });
      setImportFile(null);
      await fetchUsers();
    } catch {
      setError("Connection error while importing users.");
    } finally {
      setImportingCsv(false);
      setTimeout(() => setImportProgress(0), 400);
    }
  };

  const handleDownloadCsvFormat = () => {
    downloadUsersCsv(users, "employee-import-format.csv");
  };

  const downloadUsersCsv = (usersToDownload, fileName) => {
    if (usersToDownload.length === 0) {
      setError("There are no user accounts to download.");
      return;
    }

    const rows = [
      ["empno", "completename", "campus", "college", "role", "email", "password"],
      ...usersToDownload.map((user) => [
        user.employeeBiometricId,
        user.completeName || user.CompleteName,
        user.campus,
        user.college,
        user.role,
        user.email,
        ""
      ])
    ];
    const csv = rows.map((row) => row.map(escapeCsvValue).join(",")).join("\r\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  const handleDownloadImportedUsers = () => {
    downloadUsersCsv(importSummary?.importedUsers || [], "imported-employee-accounts.csv");
  };

  if (pageLoading) {
    return <PageSkeleton dark={isDarkMode} type="dashboard" />;
  }

  return (
    <div
      className={`ui-shell ${isDarkMode ? "ui-dark" : ""} min-h-screen p-3 md:p-4 ${
        isDarkMode ? "bg-slate-950" : "bg-slate-100"
      }`}
    >
      {isSidebarOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]" onClick={() => setIsSidebarOpen(false)}></div>

          <aside
            className={`ui-sidebar absolute left-0 top-0 h-full w-80 overflow-y-auto border-r shadow-2xl ${
              isDarkMode ? "bg-slate-900 border-slate-700" : "bg-white border-slate-200"
            }`}
          >
            <div
              className={`px-5 py-6 border-b ${
                isDarkMode ? "border-slate-800 bg-gradient-to-br from-green-950 to-slate-900" : "border-slate-200 bg-gradient-to-br from-green-50 via-white to-amber-50"
              }`}
            >
              <div className="relative text-center">
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(false)}
                  aria-label="Close sidebar"
                  className={`absolute right-0 top-0 p-2 rounded-xl border transition-colors ${
                    isDarkMode ? "border-slate-700 text-slate-200 hover:bg-slate-800" : "border-slate-300 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
                <div className={`mx-auto flex h-16 w-16 items-center justify-center rounded-full border-4 shadow-sm ${isDarkMode ? "border-green-300 bg-slate-800 text-green-300" : "border-green-700 bg-white text-green-700"}`}>
                  <Landmark className="h-8 w-8" />
                </div>
                <h2 className={`ui-brand-title mt-3 text-lg font-bold ${isDarkMode ? "text-white" : "text-slate-900"}`}>Municipality of Bongabong</h2>
                <p className={`ui-brand-subtitle mt-1 text-xs italic ${isDarkMode ? "text-slate-400" : "text-slate-600"}`}>Attendance and Payroll Management System</p>
              </div>

            </div>

            <div className="p-4">
              <nav className="ui-nav space-y-2">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = location.pathname === item.to;

                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setIsSidebarOpen(false)}
                      className={`ui-nav-link ${isActive ? "is-active" : ""} group flex items-center gap-3 rounded-xl border px-3 py-3 transition-all ${
                        isActive
                          ? "border-green-600 bg-green-600 text-white shadow-lg shadow-green-600/20"
                          : isDarkMode
                          ? "border-slate-800 bg-slate-800/40 text-slate-200 hover:border-slate-700 hover:bg-slate-800"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:border-green-200 hover:bg-green-50"
                      }`}
                    >
                      <span className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
                        isActive
                          ? "bg-white/20"
                          : isDarkMode
                          ? "bg-slate-700 text-slate-200 group-hover:bg-slate-700"
                          : "bg-white text-slate-600 group-hover:bg-green-100"
                      }`}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="text-sm font-medium">{item.label}</span>
                    </Link>
                  );
                })}
              </nav>

              <button
                type="button"
                onClick={handleLogout}
                className="w-full mt-4 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-medium transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Logout
              </button>
            </div>
          </aside>
        </div>
      )}

      <div className="ui-layout max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-[288px_minmax(0,1fr)] gap-4 items-start">
        <aside
          className={`ui-sidebar sticky top-4 hidden h-[calc(100vh-2rem)] max-h-[calc(100vh-2rem)] self-start overflow-y-auto rounded-3xl border shadow-sm md:block ${
            isDarkMode ? "bg-slate-900 border-slate-700" : "bg-white border-slate-200"
          }`}
        >
          <div
            className={`px-5 py-6 border-b ${
              isDarkMode ? "border-slate-800 bg-gradient-to-br from-green-950 to-slate-900" : "border-slate-200 bg-gradient-to-br from-green-50 via-white to-amber-50"
            }`}
          >
            <div className="ui-brand text-center">
              <div className={`ui-brand-logo mx-auto flex h-16 w-16 items-center justify-center rounded-full border-4 shadow-sm ${isDarkMode ? "border-green-300 bg-slate-800 text-green-300" : "border-green-700 bg-white text-green-700"}`}>
                <Landmark className="h-8 w-8" />
              </div>
              <h2 className={`ui-brand-title mt-3 text-lg font-bold ${isDarkMode ? "text-white" : "text-slate-900"}`}>Municipality of Bongabong</h2>
              <p className={`ui-brand-subtitle mt-1 text-xs italic ${isDarkMode ? "text-slate-400" : "text-slate-600"}`}>Attendance and Payroll Management System</p>
            </div>

          </div>

          <div className="p-4">
            <nav className="ui-nav space-y-2">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = location.pathname === item.to;

                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`ui-nav-link ${isActive ? "is-active" : ""} group flex items-center gap-3 rounded-xl border px-3 py-3 transition-all ${
                      isActive
                        ? "border-green-600 bg-green-600 text-white shadow-lg shadow-green-600/20"
                        : isDarkMode
                        ? "border-slate-800 bg-slate-800/40 text-slate-200 hover:border-slate-700 hover:bg-slate-800"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:border-green-200 hover:bg-green-50"
                    }`}
                  >
                    <span className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
                      isActive
                        ? "bg-white/20"
                        : isDarkMode
                        ? "bg-slate-700 text-slate-200 group-hover:bg-slate-700"
                        : "bg-white text-slate-600 group-hover:bg-green-100"
                    }`}>
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="text-sm font-medium">{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full mt-4 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-medium transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Logout
            </button>
          </div>
        </aside>

        <main
          className={`ui-main rounded-2xl shadow-sm overflow-hidden border ${
            isDarkMode ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"
          }`}
        >
          <div className="px-6 pt-4 md:hidden">
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                className={`inline-flex items-center justify-center p-2 rounded-lg border ${
                  isDarkMode
                    ? "bg-slate-700 border-slate-600 text-slate-200"
                    : "bg-white border-slate-300 text-slate-700"
                }`}
                aria-label="Open navigation menu"
              >
                <Menu className="w-4 h-4" />
              </button>
          </div>

          <div className="p-6 md:p-8 space-y-4">
            <div>
              <h1 className={`text-3xl font-bold flex items-center gap-2 ${isDarkMode ? "text-white" : "text-slate-900"}`}>
                <Users className="w-8 h-8 text-emerald-600" />
                User Management
              </h1>
              <p className={`${isDarkMode ? "text-slate-400" : "text-slate-600"} mt-2`}>
                Signed in as {adminEmail} ({role.toUpperCase()})
              </p>
            </div>

            <form onSubmit={handleImportUsers} className={`rounded-xl border p-4 space-y-3 ${
              isDarkMode ? "border-slate-700 bg-slate-700/20" : "border-slate-200 bg-slate-50"
            }`}>
              <h2 className={`text-base font-semibold ${isDarkMode ? "text-white" : "text-slate-900"}`}>Import Employees via CSV</h2>
              <p className={`text-xs ${isDarkMode ? "text-slate-300" : "text-slate-600"}`}>
                Download CSV Format saves the current user accounts in import-compatible columns. Passwords are not included; missing passwords are generated during import.
              </p>

              <button
                type="button"
                onClick={handleDownloadCsvFormat}
                disabled={loadingUsers || users.length === 0}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-sm bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600"
              >
                <Download className="w-4 h-4" />
                Download CSV Format
              </button>

              <input
                type="file"
                accept=".csv,.txt,text/csv,text/plain"
                onChange={(event) => {
                  const selected = event.target.files?.[0] || null;
                  setImportFile(selected);
                }}
                className={`w-full px-3 py-2 rounded-lg border text-sm ${
                  isDarkMode ? "bg-slate-800 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"
                }`}
              />

              <button
                type="submit"
                disabled={importingCsv || !importFile}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm"
              >
                {importingCsv ? <Loader className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                Import CSV
              </button>

              {(importingCsv || importProgress > 0) && (
                <div className="space-y-1">
                  <div className={`w-full h-2 rounded-full overflow-hidden ${isDarkMode ? "bg-slate-700" : "bg-slate-200"}`}>
                    <div className="h-full bg-blue-600 transition-all duration-200" style={{ width: `${importProgress}%` }} />
                  </div>
                  <p className={`text-xs ${isDarkMode ? "text-slate-300" : "text-slate-600"}`}>Uploading... {importProgress}%</p>
                </div>
              )}

              {importSummary && (
                <div className={`rounded-lg border p-3 text-xs ${isDarkMode ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200" : "bg-emerald-50 border-emerald-200 text-emerald-700"}`}>
                  <p>
                    Created: {importSummary.createdCount} · Already existed: {importSummary.alreadyExistsCount} · Skipped: {importSummary.skippedCount}
                  </p>
                  {importSummary.skippedCount > 0 && (
                    <ul className="mt-1 list-inside list-disc">
                      {importSummary.missingBiometricIdRows > 0 && <li>{importSummary.missingBiometricIdRows} row(s) missing an employee ID.</li>}
                      {importSummary.duplicateBiometricIds.length > 0 && (
                        <li>Repeated employee IDs in the CSV: {importSummary.duplicateBiometricIds.join(", ")}</li>
                      )}
                      {importSummary.invalidCampusBiometricIds.length > 0 && (
                        <li>Invalid office for employee IDs: {importSummary.invalidCampusBiometricIds.join(", ")}</li>
                      )}
                      {importSummary.campusMismatchBiometricIds.length > 0 && (
                        <li>Outside your office access for employee IDs: {importSummary.campusMismatchBiometricIds.join(", ")}</li>
                      )}
                    </ul>
                  )}
                  {importSummary.importedUsers.length > 0 && (
                    <div className="mt-2 space-y-1">
                      <p>Download includes employee ID, name, email, office, college, and role. Passwords are not included.</p>
                      <button
                        type="button"
                        onClick={handleDownloadImportedUsers}
                        className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-emerald-700"
                      >
                        <Download className="h-4 w-4" />
                        Download Imported Accounts CSV
                      </button>
                    </div>
                  )}
                </div>
              )}
            </form>

            {error && (
              <div className={`rounded-lg border p-3 text-sm ${isDarkMode ? "bg-red-500/10 border-red-500/30 text-red-200" : "bg-red-50 border-red-200 text-red-700"}`}>
                {error}
              </div>
            )}

            <div className={`rounded-xl border p-4 grid grid-cols-1 md:grid-cols-3 gap-3 ${
              isDarkMode ? "border-slate-700 bg-slate-700/20" : "border-slate-200 bg-slate-50"
            }`}>
              <div className="space-y-1">
                <label className={`text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-600"}`}>Search</label>
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Search name, email, ID, role..."
                  className={`w-full px-3 py-2 rounded-lg border text-sm ${
                    isDarkMode ? "bg-slate-800 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"
                  }`}
                />
              </div>

              <div className="space-y-1">
                  <label className={`text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-600"}`}>Office</label>
                <select
                  value={campusFilter}
                  onChange={(event) => setCampusFilter(event.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border text-sm ${
                    isDarkMode ? "bg-slate-800 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"
                  }`}
                >
                  {OFFICE_OPTIONS.map((office) => (
                    <option key={office.value} value={office.value}>
                      {office.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className={`text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-600"}`}>Rows per page</label>
                <select
                  value={String(rowsPerPage)}
                  onChange={(event) => setRowsPerPage(Number(event.target.value) || 10)}
                  className={`w-full px-3 py-2 rounded-lg border text-sm ${
                    isDarkMode ? "bg-slate-800 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"
                  }`}
                >
                  <option value="10">10</option>
                  <option value="20">20</option>
                  <option value="50">50</option>
                </select>
              </div>
            </div>

            {loadingUsers ? (
              <div className="space-y-3 animate-pulse">
                <div className={`h-12 rounded-lg ${isDarkMode ? "bg-slate-700" : "bg-slate-200"}`}></div>
                <div className={`h-12 rounded-lg ${isDarkMode ? "bg-slate-700" : "bg-slate-200"}`}></div>
                <div className={`h-12 rounded-lg ${isDarkMode ? "bg-slate-700" : "bg-slate-200"}`}></div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1120px] border-collapse">
                  <thead>
                    <tr className={isDarkMode ? "text-slate-300" : "text-slate-700"}>
                      <th className="text-left py-3 px-2">User</th>
                      <th className="text-left py-3 px-2">Biometric ID</th>
                      <th className="text-left py-3 px-2">Role</th>
                      <th className="text-left py-3 px-2">Office</th>
                      <th className="text-left py-3 px-2">Status</th>
                      <th className="text-left py-3 px-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedUsers.map((user) => (
                      <tr key={user.id} className={`border-t ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
                        <td className="py-3 px-2">
                          <div className="inline-flex items-center gap-3">
                            {user.profilePictureUrl ? (
                              <img
                                src={user.profilePictureUrl}
                                alt={user.CompleteName}
                                className="w-10 h-10 rounded-full object-cover border border-emerald-500/30"
                              />
                            ) : (
                              <div className={`w-10 h-10 rounded-full inline-flex items-center justify-center border ${
                                isDarkMode ? "border-slate-600 bg-slate-700 text-slate-300" : "border-slate-300 bg-white text-slate-500"
                              }`}>
                                <UserCircle className="w-6 h-6" />
                              </div>
                            )}
                            <div>
                              <p className={isDarkMode ? "text-white font-medium" : "text-slate-900 font-medium"}>{user.CompleteName}</p>
                              <p className={isDarkMode ? "text-slate-400 text-sm" : "text-slate-600 text-sm"}>{user.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-2">
                          <div className="inline-flex items-center gap-2">
                            <Fingerprint className={`w-4 h-4 ${isDarkMode ? "text-slate-400" : "text-slate-500"}`} />
                            <span className={`text-sm ${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>
                              {user.employeeBiometricId || "Not set"}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-2">
                          <span className={`px-2 py-1 rounded text-xs font-medium ${user.role === "admin" ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"}`}>
                            {user.role}
                          </span>
                        </td>
                        <td className={`py-3 px-2 text-sm ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>
                          {formatOfficeLabel(user.campus)}
                        </td>
                        <td className="py-3 px-2">
                          <div className="flex flex-col gap-1">
                            <span className={`text-xs font-medium ${user.isBanned ? "text-red-500" : "text-green-600"}`}>
                              {user.isBanned ? "Banned" : "Active"}
                            </span>
                            <span className={`text-xs font-medium ${user.verified ? "text-blue-600" : "text-slate-500"}`}>
                              {user.verified ? "Verified" : "Unverified"}
                            </span>
                            {user.flexiTime && (
                              <span className="text-xs font-medium text-violet-600">Flexi-time</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-2">
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => handleBanToggle(user)}
                              disabled={actionLoadingId === user.id}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-white ${
                                user.isBanned ? "bg-green-600 hover:bg-green-700" : "bg-red-600 hover:bg-red-700"
                              }`}
                            >
                              {actionLoadingId === user.id ? <Loader className="w-3 h-3 animate-spin" /> : user.isBanned ? <ShieldCheck className="w-3 h-3" /> : <ShieldBan className="w-3 h-3" />}
                              {user.isBanned ? "Unban" : "Ban"}
                            </button>

                            <button
                              type="button"
                              onClick={() => runUserAction(user.id, "toggle-role")}
                              disabled={actionLoadingId === user.id}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs bg-amber-600 hover:bg-amber-700 text-white"
                              hidden={role !== "admin"}
                            >
                              <Users className="w-3 h-3" />
                              Next Role
                            </button>

                            <button
                              type="button"
                              onClick={() => handleSetBiometricId(user)}
                              disabled={actionLoadingId === user.id}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs bg-indigo-600 hover:bg-indigo-700 text-white"
                            >
                              <Fingerprint className="w-3 h-3" />
                              {user.employeeBiometricId ? "Change Biometric ID" : "Set Biometric ID"}
                            </button>

                            <button
                              type="button"
                              onClick={() => runUserAction(user.id, "flexi-time", { flexiTime: !user.flexiTime })}
                              disabled={actionLoadingId === user.id}
                              title="Late is based on the shift start time, with a 1-minute grace period."
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-white ${
                                user.flexiTime ? "bg-violet-700 hover:bg-violet-800" : "bg-slate-600 hover:bg-slate-700"
                              }`}
                            >
                              <Clock3 className="w-3 h-3" />
                              {user.flexiTime ? "Disable Flexi-time" : "Enable Flexi-time"}
                            </button>

                            <button
                              type="button"
                              onClick={() => runUserAction(user.id, "toggle-verify")}
                              disabled={actionLoadingId === user.id}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                            >
                              <BadgeCheck className="w-3 h-3" />
                              {user.verified ? "Unverify" : "Verify"}
                            </button>
                          </div>

                        </td>
                      </tr>
                    ))}
                    {paginatedUsers.length === 0 && (
                      <tr>
                        <td
                          colSpan={6}
                          className={`py-6 px-2 text-center text-sm ${isDarkMode ? "text-slate-400" : "text-slate-600"}`}
                        >
                          No users match your current filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {!loadingUsers && filteredUsers.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className={`text-sm ${isDarkMode ? "text-slate-300" : "text-slate-600"}`}>
                  Showing {(currentPage - 1) * rowsPerPage + 1}
                  -{Math.min(currentPage * rowsPerPage, filteredUsers.length)} of {filteredUsers.length}
                </p>

                <div className="inline-flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={currentPage <= 1}
                    className={`px-3 py-2 rounded-lg border text-sm disabled:opacity-60 ${
                      isDarkMode
                        ? "border-slate-600 text-slate-200 hover:bg-slate-700"
                        : "border-slate-300 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    Previous
                  </button>

                  <span className={`text-sm ${isDarkMode ? "text-slate-300" : "text-slate-600"}`}>
                    Page {currentPage} of {totalPages}
                  </span>

                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                    disabled={currentPage >= totalPages}
                    className={`px-3 py-2 rounded-lg border text-sm disabled:opacity-60 ${
                      isDarkMode
                        ? "border-slate-600 text-slate-200 hover:bg-slate-700"
                        : "border-slate-300 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>
      </div>
      {biometricDialogUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget && actionLoadingId !== biometricDialogUser.id) setBiometricDialogUser(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="biometric-dialog-title"
            onSubmit={handleSaveBiometricId}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-blue-200 bg-white text-slate-900 shadow-2xl"
          >
            <header className="relative flex items-center gap-3 overflow-hidden bg-gradient-to-r from-blue-950 via-blue-800 to-blue-600 px-5 py-3 text-white">
              <Fingerprint className="h-8 w-8 shrink-0" />
              <div className="h-9 border-l border-white/50" />
              <div className="min-w-0 flex-1">
                <h2 id="biometric-dialog-title" className="font-semibold">{biometricDialogUser.employeeBiometricId ? "Change Biometric ID" : "Set Biometric ID"}</h2>
                <p className="truncate text-sm text-blue-100">for {biometricDialogUser.CompleteName}</p>
              </div>
              <button type="button" onClick={() => setBiometricDialogUser(null)} disabled={actionLoadingId === biometricDialogUser.id} aria-label="Close biometric ID dialog" className="rounded p-1 hover:bg-white/15 disabled:opacity-50"><X className="h-5 w-5" /></button>
            </header>
            <div className="p-5 sm:p-6">
              <div className="flex items-center gap-4">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700"><Fingerprint className="h-9 w-9" /></span>
                <p className="text-sm text-slate-700">Please enter the Biometric ID assigned to <strong>{biometricDialogUser.CompleteName}</strong>.</p>
              </div>
              <label htmlFor="employee-biometric-id" className="sr-only">Biometric ID</label>
              <div className="mt-4 flex items-center gap-3 rounded-xl border-2 border-blue-400 px-3 py-2.5 shadow-sm focus-within:ring-2 focus-within:ring-blue-200">
                <Fingerprint className="h-5 w-5 shrink-0 text-blue-700" />
                <input
                  id="employee-biometric-id"
                  autoFocus
                  required
                  type="text"
                  value={biometricIdInput}
                  onChange={(event) => setBiometricIdInput(event.target.value)}
                  placeholder="Enter Biometric ID (e.g. 15)"
                  maxLength={64}
                  className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
                />
              </div>
            </div>
            <footer className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button type="button" onClick={() => setBiometricDialogUser(null)} disabled={actionLoadingId === biometricDialogUser.id} className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 px-4 py-2 text-sm font-medium text-blue-800 hover:bg-blue-50 disabled:opacity-50"><X className="h-4 w-4" /> Cancel</button>
              <button type="submit" disabled={actionLoadingId === biometricDialogUser.id || !biometricIdInput.trim()} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">{actionLoadingId === biometricDialogUser.id ? <Loader className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} OK</button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}
