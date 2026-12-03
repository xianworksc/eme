import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, CalendarClock, CheckCircle2, Pencil, RefreshCw, RotateCcw, Users } from "lucide-react";
import PageSkeleton from "../components/PageSkeleton";
import AppShell from "../components/AppShell";
import OfficialTimeModal from "../components/OfficialTimeModal";
import { getAuthToken, getAuthUserFromToken } from "../utils/authSession";
import { getNetworkBasedSkeletonDelay, wait } from "../utils/networkSkeleton";
import { DEPARTMENTS, formatDepartmentLabel } from "../utils/departments";
import {
  ARRANGEMENT_LABELS,
  FALLBACK_PRESETS,
  describeTimes,
  fetchOfficialTimeSettings,
  formatDays,
  formatHours,
  requiredMinutesPerDay,
  saveDefaultOfficialTime,
  saveOfficeOfficialTime
} from "../utils/officialTime";

const ARRANGEMENT_BADGE = {
  standard: "bg-slate-100 text-slate-700 ring-slate-200",
  compressed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  flexitime: "bg-sky-50 text-sky-700 ring-sky-200",
  custom: "bg-amber-50 text-amber-800 ring-amber-200"
};
const ARRANGEMENT_BADGE_DARK = {
  standard: "bg-slate-700 text-slate-200 ring-slate-600",
  compressed: "bg-emerald-500/15 text-emerald-200 ring-emerald-500/30",
  flexitime: "bg-sky-500/15 text-sky-200 ring-sky-500/30",
  custom: "bg-amber-500/15 text-amber-200 ring-amber-500/30"
};

/**
 * Official time settings: the system default (admin) and per-department
 * schedules (admin, or HR for their own department). Per-employee schedules
 * are set from the Employees page.
 */
export default function OfficialTime() {
  const navigate = useNavigate();
  const API = import.meta.env.VITE_API_URL;
  const authUser = getAuthUserFromToken();
  const isAdmin = authUser?.role === "admin";

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");
    if (savedTheme) return savedTheme === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [pageLoading, setPageLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null); // { kind: "default" } | { kind: "office", office }

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const load = useCallback(async ({ initial = false } = {}) => {
    if (!getAuthToken()) {
      navigate("/");
      return;
    }
    setError("");
    if (!initial) setRefreshing(true);
    try {
      const [result] = await Promise.all([
        fetchOfficialTimeSettings(API),
        initial ? wait(getNetworkBasedSkeletonDelay()) : null
      ]);
      setData(result);
    } catch (err) {
      setError(err.message || "Failed to load official time settings.");
    } finally {
      setPageLoading(false);
      setRefreshing(false);
    }
  }, [API, navigate]);

  useEffect(() => {
    load({ initial: true });
  }, [load]);

  const presets = data?.presets || FALLBACK_PRESETS;
  const defaultSchedule = data?.default;

  const rows = useMemo(() => {
    if (!data) return [];
    const stats = new Map((data.officeStats || []).map((item) => [item.office, item]));
    const ownOffice = String(authUser?.campus || "").trim().toLowerCase();
    const offices = isAdmin
      ? [...new Set([...DEPARTMENTS.map((item) => item.value), ...stats.keys()])].filter((office) => office !== "unassigned")
      : [ownOffice].filter(Boolean);
    return offices
      .map((office) => {
        const own = data.offices?.[office] || null;
        return {
          office,
          label: formatDepartmentLabel(office),
          schedule: own || data.default,
          hasOwn: Boolean(own),
          employees: stats.get(office)?.employees || 0,
          personalOverrides: stats.get(office)?.personalOverrides || 0
        };
      })
      .sort((a, b) => Number(b.hasOwn) - Number(a.hasOwn) || b.employees - a.employees || a.label.localeCompare(b.label));
  }, [data, isAdmin, authUser?.campus]);

  const saveEditing = async (schedule) => {
    if (editing.kind === "default") {
      const result = await saveDefaultOfficialTime(API, schedule);
      setNotice(result.message);
    } else {
      const result = await saveOfficeOfficialTime(API, editing.office, schedule);
      setNotice(`${formatDepartmentLabel(editing.office)}: ${result.message}`);
    }
    setEditing(null);
    await load();
  };

  const resetOffice = async (office) => {
    setError("");
    try {
      const result = await saveOfficeOfficialTime(API, office, null);
      setNotice(`${formatDepartmentLabel(office)}: ${result.message}`);
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  if (pageLoading) return <PageSkeleton dark={isDarkMode} type="dashboard" />;

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const panel = isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-slate-50";
  const tableBorder = isDarkMode ? "border-slate-700" : "border-slate-200";
  const ghostButton = `inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`;
  const badge = (arrangement) => `inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${(isDarkMode ? ARRANGEMENT_BADGE_DARK : ARRANGEMENT_BADGE)[arrangement] || ""}`;

  const editingOffice = editing?.kind === "office" ? rows.find((row) => row.office === editing.office) : null;

  return (
    <AppShell
      isDarkMode={isDarkMode}
      onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      title="Official Time"
      subtitle="Work schedules used for tardiness, undertime, absences and payroll."
      icon={CalendarClock}
      headerActions={(
        <button
          type="button"
          onClick={() => load()}
          disabled={refreshing}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors disabled:opacity-60 ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200 hover:bg-slate-600" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      )}
      overlay={editing && (
        <OfficialTimeModal
          title={editing.kind === "default" ? "Default official time" : `${editingOffice?.label || formatDepartmentLabel(editing.office)} official time`}
          subtitle={editing.kind === "default"
            ? "Used by every department and employee without their own schedule."
            : `${editingOffice?.employees || 0} employee(s) in this department`}
          current={editing.kind === "default" ? defaultSchedule : editingOffice?.schedule}
          inherited={editing.kind === "office" ? defaultSchedule : null}
          inheritLabel="Follow the default official time"
          hasOverride={editing.kind === "default" || Boolean(editingOffice?.hasOwn)}
          presets={presets}
          isDarkMode={isDarkMode}
          onClose={() => setEditing(null)}
          onSave={saveEditing}
          footnote={editing.kind === "office" && editingOffice?.personalOverrides
            ? `${editingOffice.personalOverrides} employee(s) in this department have a personal official time, so this change does not apply to them.`
            : null}
        />
      )}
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

        <section className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className={`rounded-xl border p-4 ${panel}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className={`text-sm font-semibold ${strong}`}>Default official time</p>
                <p className={`mt-0.5 text-xs ${muted}`}>Applies to anyone without a department or personal schedule.</p>
              </div>
              {isAdmin && (
                <button type="button" className={ghostButton} onClick={() => setEditing({ kind: "default" })}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </button>
              )}
            </div>
            {defaultSchedule && (
              <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)_auto] gap-3 text-sm">
                <div className={`rounded-lg border p-3 ${isDarkMode ? "border-slate-700" : "border-slate-200 bg-white"}`}>
                  <dt className={muted}>Days</dt>
                  <dd className={`font-semibold ${strong}`}>{formatDays(defaultSchedule.workDays)}</dd>
                </div>
                <div className={`rounded-lg border p-3 ${isDarkMode ? "border-slate-700" : "border-slate-200 bg-white"}`}>
                  <dt className={muted}>Hours</dt>
                  <dd className={`font-semibold ${strong}`}>{describeTimes(defaultSchedule)}</dd>
                </div>
                <div className={`rounded-lg border p-3 ${isDarkMode ? "border-slate-700" : "border-slate-200 bg-white"}`}>
                  <dt className={muted}>Per week</dt>
                  <dd className={`font-semibold tabular-nums ${strong}`}>
                    {formatHours(requiredMinutesPerDay(defaultSchedule) * defaultSchedule.workDays.length)} hrs
                  </dd>
                </div>
              </dl>
            )}
            <p className={`mt-3 text-xs ${muted}`}>
              {isAdmin
                ? "Change this if most of the municipality works a different schedule, e.g. a Mon–Thu compressed work week."
                : "Only an admin can change the default. You can set your department's schedule below."}
            </p>
          </div>

          <div className={`rounded-xl border p-4 text-sm ${panel}`}>
            <p className={`font-semibold ${strong}`}>Which schedule applies?</p>
            <ol className={`mt-2 space-y-1.5 ${muted}`}>
              <li><span className={`font-medium ${strong}`}>1. Personal.</span> Set per employee on the <Link to="/employees" className="font-medium text-emerald-600 hover:underline">Employees</Link> page.</li>
              <li><span className={`font-medium ${strong}`}>2. Department.</span> Set below. Use this when a whole office is on a compressed work week.</li>
              <li><span className={`font-medium ${strong}`}>3. Default.</span> Used for everyone else.</li>
            </ol>
            <p className={`mt-3 text-xs ${muted}`}>
              Rest days are never counted as absences. On longer days, late and undertime are measured against that day&apos;s
              official time. Payroll counts a day as (hours per day ÷ 8) standard days, so missing a 10-hour day
              costs 1.25 days, and Job Order pay is pro-rated the same way (CSC MC No. 6, s. 2022).
            </p>
          </div>
        </section>

        <section className={`overflow-hidden rounded-xl border ${tableBorder}`}>
          <div className={`flex items-center justify-between gap-3 border-b px-4 py-3 ${tableBorder} ${isDarkMode ? "bg-slate-900/40" : "bg-slate-50"}`}>
            <p className={`text-sm font-semibold ${strong}`}>{isAdmin ? "Departments" : "Your department"}</p>
            <p className={`text-xs ${muted}`}>{rows.filter((row) => row.hasOwn).length} with their own schedule</p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className={isDarkMode ? "text-slate-400" : "text-slate-500"}>
                <tr className={`border-b text-left text-xs uppercase tracking-wide ${tableBorder}`}>
                  <th className="px-4 py-2.5 font-medium">Department</th>
                  <th className="px-4 py-2.5 font-medium">Arrangement</th>
                  <th className="px-4 py-2.5 font-medium">Schedule</th>
                  <th className="px-4 py-2.5 text-right font-medium">Hrs/day</th>
                  <th className="px-4 py-2.5 text-right font-medium">Employees</th>
                  <th className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.office} className={`border-b last:border-0 ${tableBorder}`}>
                    <td className={`whitespace-nowrap px-4 py-3 font-medium ${strong}`}>{row.label}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {row.hasOwn
                        ? <span className={badge(row.schedule.arrangement)}>{ARRANGEMENT_LABELS[row.schedule.arrangement]}</span>
                        : <span className={`text-xs ${muted}`}>Default</span>}
                    </td>
                    <td className={`whitespace-nowrap px-4 py-3 tabular-nums ${row.hasOwn ? strong : muted}`}>
                      <span className="font-medium">{formatDays(row.schedule.workDays)}</span>
                      <span className={muted}> · </span>
                      {describeTimes(row.schedule)}
                    </td>
                    <td className={`whitespace-nowrap px-4 py-3 text-right tabular-nums ${row.hasOwn ? strong : muted}`}>{formatHours(requiredMinutesPerDay(row.schedule))}</td>
                    <td className={`whitespace-nowrap px-4 py-3 text-right tabular-nums ${muted}`}>
                      <span className="inline-flex items-center gap-1"><Users className="h-3.5 w-3.5" />{row.employees}</span>
                      {row.personalOverrides > 0 && <span className="block text-[11px]">{row.personalOverrides} personal</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button type="button" className={ghostButton} onClick={() => setEditing({ kind: "office", office: row.office })}>
                          <Pencil className="h-3.5 w-3.5" /> {row.hasOwn ? "Edit" : "Set"}
                        </button>
                        {row.hasOwn && (
                          <button
                            type="button"
                            className={ghostButton}
                            onClick={() => resetOffice(row.office)}
                            title="Reset to the default official time"
                            aria-label={`Reset ${row.label} to the default official time`}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={6} className={`px-4 py-8 text-center ${muted}`}>Your account has no department assigned.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
