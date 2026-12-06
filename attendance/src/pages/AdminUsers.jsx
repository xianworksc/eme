import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  BadgeCheck,
  Check,
  CheckCircle2,
  Clock3,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Loader,
  MoreHorizontal,
  RefreshCw,
  ShieldBan,
  ShieldCheck,
  Upload,
  UserCog,
  UserPlus,
  X
} from "lucide-react";
import PageSkeleton from "../components/PageSkeleton";
import AppShell from "../components/AppShell";
import AddEmployeeModal from "../components/AddEmployeeModal";
import TemporaryPasswordCard from "../components/TemporaryPasswordCard";
import { getAuthToken, getAuthUserFromToken } from "../utils/authSession";
import { getNetworkBasedSkeletonDelay, wait } from "../utils/networkSkeleton";
import {
  OFFICE_OPTIONS,
  ROLE_LABELS,
  ROLE_OPTIONS,
  categoryLabel,
  dismissPasswordRequest,
  isStrongPassword,
  officeLabel,
  resetEmployeePassword,
  setEmployeeRole
} from "../utils/employeeAccounts";

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "unverified", label: "Unverified" },
  { value: "banned", label: "Banned" }
];

const statusOf = (user) => (user.isBanned ? "banned" : user.verified ? "active" : "unverified");
const hasPasswordRequest = (user) => Boolean(user.passwordResetRequestedAt);
const requestedOn = (value) => new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

const initialsOf = (name) =>
  String(name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "?";

/**
 * Accounts & Access: the login side of every employee (role, verification,
 * biometric ID, password reset, flexi-time, ban). Employees and accounts are
 * the same record, so new people are added here or from the Directory.
 */
export default function AdminUsers() {
  const navigate = useNavigate();
  const API = import.meta.env.VITE_API_URL;
  const authUser = getAuthUserFromToken();
  const role = authUser?.role || "staff";
  const isAdmin = role === "admin";

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");
    if (savedTheme) return savedTheme === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [pageLoading, setPageLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [users, setUsers] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [officeFilter, setOfficeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [menu, setMenu] = useState(null);
  const [dialog, setDialog] = useState(null);
  const [dialogInput, setDialogInput] = useState("");
  const [dialogResult, setDialogResult] = useState(null);
  // Change password dialog: "temporary" (generated) or "custom" (typed by the admin).
  const [passwordMode, setPasswordMode] = useState("temporary");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const fetchUsers = useCallback(async ({ initial = false } = {}) => {
    const token = getAuthToken();
    if (!token) {
      navigate("/");
      return;
    }

    if (!initial) setRefreshing(true);
    setError("");

    try {
      const [res] = await Promise.all([
        fetch(`${API}/api/admin/users`, { headers: { Authorization: `Bearer ${token}` } }),
        initial ? wait(getNetworkBasedSkeletonDelay()) : null
      ]);
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.message || data.error || "Failed to load accounts.");
        return;
      }

      setUsers(data.users || []);
    } catch {
      setError("Connection error while loading accounts.");
    } finally {
      setPageLoading(false);
      setRefreshing(false);
    }
  }, [API, navigate]);

  useEffect(() => {
    fetchUsers({ initial: true });
  }, [fetchUsers]);

  // Close the row menu on outside click, scroll, resize or Escape.
  useEffect(() => {
    if (!menu) return undefined;
    const close = (event) => {
      if (event.type === "keydown" && event.key !== "Escape") return;
      if (event.type === "mousedown" && menuRef.current?.contains(event.target)) return;
      setMenu(null);
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", close);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [menu]);

  // Every account is listed (the admin sees all; HR sees their office).
  const visibleUsers = users;

  const counts = useMemo(() => visibleUsers.reduce((accumulator, user) => {
    accumulator.all += 1;
    accumulator[statusOf(user)] += 1;
    if (hasPasswordRequest(user)) accumulator.password += 1;
    return accumulator;
  }, { all: 0, active: 0, unverified: 0, banned: 0, password: 0 }), [visibleUsers]);

  const filteredUsers = useMemo(() => {
    const search = searchTerm.trim().toLowerCase();
    return visibleUsers.filter((user) => {
      if (officeFilter !== "all" && String(user.campus || "").toLowerCase() !== officeFilter) return false;
      if (statusFilter === "password") {
        if (!hasPasswordRequest(user)) return false;
      } else if (statusFilter !== "all" && statusOf(user) !== statusFilter) return false;
      if (roleFilter !== "all" && String(user.role || "").toLowerCase() !== roleFilter) return false;
      if (!search) return true;
      return [user.CompleteName, user.email, user.employeeBiometricId, user.role, officeLabel(user.campus), user.position]
        .map((value) => String(value || "").toLowerCase())
        .join(" ")
        .includes(search);
    });
  }, [visibleUsers, officeFilter, statusFilter, roleFilter, searchTerm]);

  // rowsPerPage 0 = show every account on one page.
  const pageSize = rowsPerPage || Math.max(1, filteredUsers.length);
  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const page = Math.min(currentPage, totalPages);
  const paginatedUsers = filteredUsers.slice((page - 1) * pageSize, page * pageSize);

  const setFilter = (setter) => (value) => {
    setter(value);
    setCurrentPage(1);
  };

  const runUserAction = async (user, endpoint, body, successMessage) => {
    const token = getAuthToken();
    setActionLoadingId(user.id);
    setError("");

    try {
      const res = await fetch(`${API}/api/admin/users/${user.id}/${endpoint}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: body ? JSON.stringify(body) : undefined
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.message || data.error || "Action failed.");
        return false;
      }

      setNotice(successMessage || data.message || "Saved.");
      await fetchUsers();
      return true;
    } catch {
      setError("Connection error while saving.");
      return false;
    } finally {
      setActionLoadingId(null);
    }
  };

  const changeRole = async (user, nextRole) => {
    if (nextRole === user.role) return;
    setActionLoadingId(user.id);
    setError("");
    try {
      const result = await setEmployeeRole(API, user.id, nextRole);
      setUsers((current) => current.map((item) => (item.id === user.id ? { ...item, role: nextRole } : item)));
      setNotice(result.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setActionLoadingId(null);
    }
  };

  const openMenu = (event, user) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const width = 232;
    const estimatedHeight = 250;
    const top = rect.bottom + estimatedHeight > window.innerHeight ? Math.max(8, rect.top - estimatedHeight) : rect.bottom + 4;
    setMenu({ user, top, left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)) });
  };

  const openDialog = (type, user) => {
    setMenu(null);
    setDialogResult(null);
    setDialogInput(type === "biometric" ? String(user.employeeBiometricId || "") : type === "ban" ? "" : "");
    setPasswordMode("temporary");
    setNewPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setDialog({ type, user });
  };

  const closeDialog = () => {
    if (dialog && actionLoadingId === dialog.user.id) return;
    setDialog(null);
    setDialogResult(null);
  };

  const submitDialog = async (event) => {
    event.preventDefault();
    if (!dialog) return;
    const { type, user } = dialog;

    if (type === "biometric") {
      if (!dialogInput.trim()) return;
      if (await runUserAction(user, "biometric-id", { employeeBiometricId: dialogInput.trim() }, `Employee ID for ${user.CompleteName} saved.`)) setDialog(null);
      return;
    }

    if (type === "ban") {
      if (await runUserAction(user, "ban", { reason: dialogInput.trim() || "No reason provided." }, `${user.CompleteName} can no longer sign in.`)) setDialog(null);
      return;
    }

    if (type === "reset") {
      const custom = passwordMode === "custom";
      if (custom && (!isStrongPassword(newPassword) || newPassword !== confirmPassword)) return;
      setActionLoadingId(user.id);
      setError("");
      try {
        const result = await resetEmployeePassword(API, user.id, custom ? newPassword : undefined);
        setUsers((current) => current.map((item) => (item.id === user.id ? { ...item, passwordResetRequestedAt: null } : item)));
        if (custom) {
          setNotice(result.message);
          setDialog(null);
        } else {
          setDialogResult(result);
        }
      } catch (err) {
        setError(err.message);
        setDialog(null);
      } finally {
        setActionLoadingId(null);
      }
    }
  };

  if (pageLoading) {
    return <PageSkeleton dark={isDarkMode} type="dashboard" />;
  }

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const fieldClass = `w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-500 ${isDarkMode ? "border-slate-600 bg-slate-800 text-white" : "border-slate-300 bg-white text-slate-900"}`;
  const headerButton = `inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors disabled:opacity-60 ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200 hover:bg-slate-600" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`;
  const panel = isDarkMode ? "border-slate-700 bg-slate-800 text-slate-100" : "border-slate-200 bg-white text-slate-900";
  const secondaryButton = `inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors disabled:opacity-60 ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`;
  const statusBadge = {
    active: isDarkMode ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-700",
    unverified: isDarkMode ? "bg-amber-500/15 text-amber-300" : "bg-amber-50 text-amber-700",
    banned: isDarkMode ? "bg-red-500/15 text-red-300" : "bg-red-50 text-red-700"
  };
  const officeChoices = isAdmin ? OFFICE_OPTIONS : OFFICE_OPTIONS.filter((office) => visibleUsers.some((user) => String(user.campus || "").toLowerCase() === office.value));

  const dismissRequest = async (user) => {
    setMenu(null);
    setActionLoadingId(user.id);
    setError("");
    try {
      const result = await dismissPasswordRequest(API, user.id);
      setUsers((current) => current.map((item) => (item.id === user.id ? { ...item, passwordResetRequestedAt: null } : item)));
      setNotice(result.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setActionLoadingId(null);
    }
  };

  const menuItems = (user) => [
    { key: "biometric", icon: Fingerprint, label: user.employeeBiometricId ? "Change employee ID" : "Set employee ID", onClick: () => openDialog("biometric", user) },
    // Only the admin changes passwords; your own is changed in Settings.
    { key: "reset", icon: KeyRound, label: hasPasswordRequest(user) ? "Change password (requested)" : "Change password", onClick: () => openDialog("reset", user), hidden: !isAdmin || user.id === authUser?.id },
    { key: "dismiss", icon: X, label: "Dismiss password request", onClick: () => dismissRequest(user), hidden: !isAdmin || !hasPasswordRequest(user) },
    {
      key: "verify",
      icon: BadgeCheck,
      label: user.verified ? "Mark as unverified" : "Verify account",
      onClick: () => {
        setMenu(null);
        runUserAction(user, "toggle-verify", null, user.verified ? `${user.CompleteName} marked as unverified.` : `${user.CompleteName} is verified.`);
      }
    },
    {
      key: "flexi",
      icon: Clock3,
      label: user.flexiTime ? "Turn off flexi-time" : "Turn on flexi-time",
      onClick: () => {
        setMenu(null);
        runUserAction(user, "flexi-time", { flexiTime: !user.flexiTime }, `Flexi-time ${user.flexiTime ? "off" : "on"} for ${user.CompleteName}.`);
      }
    },
    user.isBanned
      ? {
          key: "unban",
          icon: ShieldCheck,
          label: "Unban (allow sign in)",
          onClick: () => {
            setMenu(null);
            runUserAction(user, "unban", null, `${user.CompleteName} can sign in again.`);
          }
        }
      : { key: "ban", icon: ShieldBan, label: "Ban (block sign in)", danger: true, onClick: () => openDialog("ban", user), hidden: user.id === authUser?.id }
  ].filter((item) => !item.hidden);

  const renderDialog = () => {
    if (!dialog) return null;
    const { type, user } = dialog;
    const busy = actionLoadingId === user.id;
    const titles = {
      biometric: user.employeeBiometricId ? "Change employee ID" : "Set employee ID",
      reset: dialogResult ? "New temporary password" : "Change password",
      ban: "Ban account?"
    };

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget && !dialogResult) closeDialog();
        }}
      >
        <form role="dialog" aria-modal="true" aria-labelledby="account-dialog-title" onSubmit={submitDialog} className={`w-full max-w-md rounded-2xl border shadow-2xl ${panel}`}>
          <div className={`flex items-start justify-between gap-3 border-b px-5 py-4 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
            <div className="min-w-0">
              <h2 id="account-dialog-title" className="text-lg font-semibold">{titles[type]}</h2>
              <p className={`truncate text-sm ${muted}`}>{user.CompleteName} · {user.email}</p>
            </div>
            <button type="button" onClick={closeDialog} disabled={busy} aria-label="Close" className={`rounded-lg border p-1.5 ${isDarkMode ? "border-slate-600 text-slate-300 hover:bg-slate-700" : "border-slate-300 text-slate-600 hover:bg-slate-100"}`}>
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-4 px-5 py-5">
            {type === "biometric" && (
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium">Employee ID on the biometric device</span>
                <input autoFocus required value={dialogInput} onChange={(event) => setDialogInput(event.target.value)} maxLength={50} placeholder="e.g. 1015" className={`${fieldClass} font-mono`} />
                <span className={`mt-1 block text-xs ${muted}`}>Attendance logs are matched to the employee by this ID.</span>
              </label>
            )}

            {type === "ban" && (
              <>
                <p className="text-sm">{user.CompleteName} will not be able to sign in until unbanned. Their employee record and history stay.</p>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium">Reason (optional)</span>
                  <input autoFocus value={dialogInput} onChange={(event) => setDialogInput(event.target.value)} placeholder="e.g. Resigned, end of contract" className={fieldClass} />
                </label>
              </>
            )}

            {type === "reset" && !dialogResult && (
              <>
                {hasPasswordRequest(user) && (
                  <p className={`rounded-lg border px-3 py-2 text-sm ${isDarkMode ? "border-amber-500/30 bg-amber-500/10 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
                    {user.CompleteName} asked for a new password on {requestedOn(user.passwordResetRequestedAt)}.
                  </p>
                )}
                <fieldset className="space-y-2">
                  <legend className="mb-1.5 text-sm font-medium">New password</legend>
                  {[
                    ["temporary", "Generate a temporary password", "Shown once for you to copy and give to the employee."],
                    ["custom", "Type a new password", "Set the password yourself."]
                  ].map(([value, label, hint]) => (
                    <label key={value} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 text-sm ${passwordMode === value ? "border-emerald-500 ring-1 ring-emerald-500" : isDarkMode ? "border-slate-600" : "border-slate-300"}`}>
                      <input type="radio" name="password-mode" value={value} checked={passwordMode === value} onChange={() => setPasswordMode(value)} className="mt-0.5 accent-emerald-600" />
                      <span><span className="block font-medium">{label}</span><span className={`block text-xs ${muted}`}>{hint}</span></span>
                    </label>
                  ))}
                </fieldset>
                {passwordMode === "custom" && (
                  <div className="space-y-3">
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium">New password</span>
                      <span className="relative block">
                        <input autoFocus type={showPassword ? "text" : "password"} autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className={`${fieldClass} pr-10`} />
                        <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"} className={`absolute right-2 top-1/2 -translate-y-1/2 p-1 ${muted}`}>
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </span>
                      <span className={`mt-1 block text-xs ${newPassword && !isStrongPassword(newPassword) ? (isDarkMode ? "text-red-300" : "text-red-600") : muted}`}>At least 8 characters with uppercase, lowercase, a number and a special character.</span>
                    </label>
                    <label className="block">
                      <span className="mb-1.5 block text-sm font-medium">Confirm new password</span>
                      <input type={showPassword ? "text" : "password"} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className={fieldClass} />
                      {confirmPassword && confirmPassword !== newPassword && <span className={`mt-1 block text-xs ${isDarkMode ? "text-red-300" : "text-red-600"}`}>The passwords do not match.</span>}
                    </label>
                  </div>
                )}
                <p className={`text-xs ${muted}`}>The current password stops working. Ask {user.CompleteName} to change it in Settings after signing in.</p>
              </>
            )}

            {type === "reset" && dialogResult && (
              <>
                <TemporaryPasswordCard email={dialogResult.employee.email} password={dialogResult.temporaryPassword} isDarkMode={isDarkMode} />
                <p className={`text-xs ${muted}`}>Copy it now. It is not shown again. Ask the employee to change it in Settings.</p>
              </>
            )}
          </div>

          <div className={`flex justify-end gap-2 border-t px-5 py-3 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
            {dialogResult ? (
              <button type="button" onClick={closeDialog} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">Done</button>
            ) : (
              <>
                <button type="button" onClick={closeDialog} disabled={busy} className={secondaryButton}>Cancel</button>
                <button
                  type="submit"
                  disabled={busy || (type === "biometric" && !dialogInput.trim()) || (type === "reset" && passwordMode === "custom" && (!isStrongPassword(newPassword) || newPassword !== confirmPassword))}
                  className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${type === "ban" ? "bg-red-600 hover:bg-red-700" : "bg-emerald-600 hover:bg-emerald-700"}`}
                >
                  {busy ? <Loader className="h-4 w-4 animate-spin" /> : type === "ban" ? <ShieldBan className="h-4 w-4" /> : type === "reset" ? <KeyRound className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                  {type === "ban" ? "Ban account" : type === "reset" ? (passwordMode === "custom" ? "Set password" : "Generate password") : "Save"}
                </button>
              </>
            )}
          </div>
        </form>
      </div>
    );
  };

  const overlay = showAddEmployee ? (
    <AddEmployeeModal
      API={API}
      isDarkMode={isDarkMode}
      onClose={() => setShowAddEmployee(false)}
      onCreated={() => fetchUsers()}
    />
  ) : renderDialog();

  return (
    <AppShell
      isDarkMode={isDarkMode}
      onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      title="Accounts & Access"
      subtitle={isAdmin ? "Sign-in, roles and access for every employee." : `Sign-in and access for employees of ${officeLabel(authUser?.campus) || "your office"}.`}
      icon={UserCog}
      headerActions={(
        <>
          <button type="button" onClick={() => fetchUsers()} disabled={refreshing} className={headerButton} aria-label="Refresh">
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <Link to="/employees/import" className={headerButton}>
            <Upload className="h-4 w-4" />
            <span className="hidden sm:inline">Batch upload</span>
          </Link>
          <button type="button" onClick={() => setShowAddEmployee(true)} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700">
            <UserPlus className="h-4 w-4" />
            Add employee
          </button>
        </>
      )}
      overlay={overlay}
    >
      <div className="space-y-5 p-5 md:p-6">
        {error && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`} role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError("")} aria-label="Dismiss"><X className="h-4 w-4" /></button>
          </div>
        )}
        {notice && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`} role="status">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            {notice}
          </div>
        )}

        {isAdmin && counts.password > 0 && statusFilter !== "password" && (
          <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-sm ${isDarkMode ? "border-amber-500/30 bg-amber-500/10 text-amber-100" : "border-amber-200 bg-amber-50 text-amber-900"}`} role="status">
            <span className="flex items-center gap-2"><KeyRound className="h-4 w-4 shrink-0" />{counts.password} {counts.password === 1 ? "employee has" : "employees have"} asked for a new password.</span>
            <button type="button" onClick={() => setFilter(setStatusFilter)("password")} className="rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-700">Review requests</button>
          </div>
        )}

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Account status">
          {[...STATUS_FILTERS, ...(isAdmin ? [{ value: "password", label: "Password requests" }] : [])].map((filter) => {
            const active = statusFilter === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(setStatusFilter)(filter.value)}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                  active
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : isDarkMode ? "border-slate-600 bg-slate-700/60 text-slate-200 hover:bg-slate-700" : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50"
                }`}
              >
                {filter.label}
                <span className={`rounded-full px-1.5 text-xs ${active ? "bg-white/20" : isDarkMode ? "bg-slate-600" : "bg-slate-100 text-slate-600"}`}>{counts[filter.value]}</span>
              </button>
            );
          })}
        </div>

        <div className={`grid grid-cols-1 gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-4 ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-slate-50"}`}>
          <label className="block sm:col-span-2 lg:col-span-1">
            <span className={`mb-1 block text-xs font-medium ${muted}`}>Search</span>
            <input type="search" value={searchTerm} onChange={(event) => setFilter(setSearchTerm)(event.target.value)} placeholder="Name, email, employee ID…" className={fieldClass} />
          </label>
          <label className="block">
            <span className={`mb-1 block text-xs font-medium ${muted}`}>Office</span>
            <select value={officeFilter} onChange={(event) => setFilter(setOfficeFilter)(event.target.value)} className={fieldClass}>
              <option value="all">All offices</option>
              {officeChoices.map((office) => <option key={office.value} value={office.value}>{office.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className={`mb-1 block text-xs font-medium ${muted}`}>Role</span>
            <select value={roleFilter} onChange={(event) => setFilter(setRoleFilter)(event.target.value)} className={fieldClass}>
              <option value="all">All roles</option>
              {ROLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <label className="block">
            <span className={`mb-1 block text-xs font-medium ${muted}`}>Rows per page</span>
            <select value={rowsPerPage} onChange={(event) => setFilter(setRowsPerPage)(Number(event.target.value))} className={fieldClass}>
              {[10, 20, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
              <option value={0}>All</option>
            </select>
          </label>
        </div>

        <div className={`overflow-x-auto rounded-xl border ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
          <table className="w-full min-w-[860px] border-collapse text-sm">
            <thead className={isDarkMode ? "bg-slate-900/60 text-slate-300" : "bg-slate-50 text-slate-600"}>
              <tr>
                <th className="px-3 py-2.5 text-left font-semibold">Employee</th>
                <th className="px-3 py-2.5 text-left font-semibold">Employee ID</th>
                <th className="px-3 py-2.5 text-left font-semibold">Office</th>
                <th className="px-3 py-2.5 text-left font-semibold">Role</th>
                <th className="px-3 py-2.5 text-left font-semibold">Status</th>
                <th className="px-3 py-2.5 text-right font-semibold"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {paginatedUsers.map((user) => {
                const status = statusOf(user);
                const busy = actionLoadingId === user.id;
                const isSelf = user.id === authUser?.id;
                return (
                  <tr key={user.id} className={`border-t ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-3">
                        {user.profilePictureUrl ? (
                          <img src={user.profilePictureUrl} alt="" className="h-9 w-9 rounded-full object-cover" />
                        ) : (
                          <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${isDarkMode ? "bg-slate-700 text-slate-200" : "bg-emerald-50 text-emerald-700"}`}>{initialsOf(user.CompleteName)}</span>
                        )}
                        <div className="min-w-0">
                          <p className={`truncate font-medium ${strong}`}>{user.CompleteName}{isSelf && <span className={`ml-1.5 text-xs font-normal ${muted}`}>(you)</span>}</p>
                          <p className={`truncate text-xs ${muted}`}>{user.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {user.employeeBiometricId
                        ? <span className={`font-mono ${strong}`}>{user.employeeBiometricId}</span>
                        : <button type="button" onClick={() => openDialog("biometric", user)} className="text-xs font-medium text-amber-600 hover:underline">Set ID</button>}
                    </td>
                    <td className={`px-3 py-2.5 ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>
                      {officeLabel(user.campus)}
                      {user.employeeCategory && <span className={`block text-xs ${muted}`}>{categoryLabel(user.employeeCategory)}</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {isAdmin && !isSelf ? (
                        <select
                          aria-label={`Role for ${user.CompleteName}`}
                          value={user.role}
                          disabled={busy}
                          onChange={(event) => changeRole(user, event.target.value)}
                          className={`rounded-md border px-2 py-1 text-xs font-medium ${isDarkMode ? "border-slate-600 bg-slate-800 text-slate-100" : "border-slate-300 bg-white text-slate-800"}`}
                        >
                          {ROLE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                      ) : (
                        <span className={`rounded-md px-2 py-1 text-xs font-medium ${isDarkMode ? "bg-slate-700 text-slate-200" : "bg-slate-100 text-slate-700"}`}>{ROLE_LABELS[user.role] || user.role}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusBadge[status]}`}>{status === "active" ? "Active" : status === "banned" ? "Banned" : "Unverified"}</span>
                        {user.flexiTime && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${isDarkMode ? "bg-violet-500/15 text-violet-300" : "bg-violet-50 text-violet-700"}`}>Flexi-time</span>}
                        {hasPasswordRequest(user) && (isAdmin ? (
                          <button type="button" onClick={() => openDialog("reset", user)} title={`Requested ${requestedOn(user.passwordResetRequestedAt)}`} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium hover:underline ${isDarkMode ? "bg-amber-500/15 text-amber-300" : "bg-amber-100 text-amber-800"}`}>
                            <KeyRound className="h-3 w-3" />Password requested
                          </button>
                        ) : (
                          <span title={`Requested ${requestedOn(user.passwordResetRequestedAt)}`} className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${isDarkMode ? "bg-amber-500/15 text-amber-300" : "bg-amber-100 text-amber-800"}`}>
                            <KeyRound className="h-3 w-3" />Password requested
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={(event) => (menu?.user.id === user.id ? setMenu(null) : openMenu(event, user))}
                        disabled={busy}
                        aria-haspopup="menu"
                        aria-expanded={menu?.user.id === user.id}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}
                      >
                        {busy ? <Loader className="h-3.5 w-3.5 animate-spin" /> : <MoreHorizontal className="h-3.5 w-3.5" />}
                        Manage
                      </button>
                    </td>
                  </tr>
                );
              })}
              {paginatedUsers.length === 0 && (
                <tr>
                  <td colSpan={6} className={`px-3 py-10 text-center text-sm ${muted}`}>
                    {visibleUsers.length === 0 ? "No employees yet. Use Add employee or Batch upload to get started." : statusFilter === "password" ? "No password requests right now." : "No accounts match your filters."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {filteredUsers.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={`text-sm ${muted}`}>
              Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filteredUsers.length)} of {filteredUsers.length}
            </p>
            <div className="inline-flex items-center gap-2">
              <button type="button" onClick={() => setCurrentPage(Math.max(1, page - 1))} disabled={page <= 1} className={secondaryButton}>Previous</button>
              <span className={`text-sm ${muted}`}>Page {page} of {totalPages}</span>
              <button type="button" onClick={() => setCurrentPage(Math.min(totalPages, page + 1))} disabled={page >= totalPages} className={secondaryButton}>Next</button>
            </div>
          </div>
        )}
      </div>

      {menu && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`Actions for ${menu.user.CompleteName}`}
          style={{ position: "fixed", top: menu.top, left: menu.left, width: 232 }}
          className={`z-40 overflow-hidden rounded-xl border py-1 shadow-xl ${isDarkMode ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-white"}`}
        >
          {menuItems(menu.user).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                onClick={item.onClick}
                className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors ${
                  item.danger
                    ? isDarkMode ? "text-red-300 hover:bg-red-500/10" : "text-red-600 hover:bg-red-50"
                    : isDarkMode ? "text-slate-200 hover:bg-slate-700" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
