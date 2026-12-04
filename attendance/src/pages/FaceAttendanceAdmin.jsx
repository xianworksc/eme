import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, CheckCircle2, LoaderCircle, Lock, RefreshCw, ScanFace, Search, Trash2, Unlock, UserCheck, Users, XCircle } from "lucide-react";
import AppShell from "../components/AppShell";
import { getAuthToken } from "../utils/authSession";
import { SLOT_LABELS, faceApiRequest, formatClock12 } from "../utils/faceAttendanceApi";

const todayString = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};

const FILTERS = [
  ["all", "All"],
  ["locked", "Locked"],
  ["failed", "With failures"],
  ["unregistered", "No face registered"]
];

/** HR/admin view of face registrations, daily attempts and 3-strike locks. */
export default function FaceAttendanceAdmin() {
  const navigate = useNavigate();
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");
    if (savedTheme) return savedTheme === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [date, setDate] = useState(todayString);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [busyId, setBusyId] = useState(null);

  useEffect(() => { localStorage.setItem("theme", isDarkMode ? "dark" : "light"); }, [isDarkMode]);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const load = useCallback(async () => {
    if (!getAuthToken()) {
      navigate("/");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const { ok, data: result } = await faceApiRequest(`/admin/overview?date=${encodeURIComponent(date)}`);
      if (!ok) throw new Error(result.message || "Unable to load face attendance.");
      setData(result);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }, [date, navigate]);

  useEffect(() => { load(); }, [load]);

  const employees = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (data?.employees || []).filter((employee) => {
      if (filter === "locked" && !employee.locked) return false;
      if (filter === "failed" && employee.failedCount === 0) return false;
      if (filter === "unregistered" && employee.registered) return false;
      return !query || `${employee.name} ${employee.email} ${employee.employeeBiometricId || ""} ${employee.department || ""}`.toLowerCase().includes(query);
    });
  }, [data, filter, search]);

  const runAction = async (employee, action) => {
    if (action === "reset" && !window.confirm(`Clear the registered face of ${employee.name}? They must register their face again before using face attendance.`)) return;
    setBusyId(employee.id);
    setError("");
    try {
      const { ok, data: result } = action === "unlock"
        ? await faceApiRequest(`/admin/users/${employee.id}/unlock`, { method: "POST" })
        : await faceApiRequest(`/admin/users/${employee.id}/face`, { method: "DELETE" });
      if (!ok) throw new Error(result.message || "Action failed.");
      setNotice(result.message);
      await load();
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setBusyId(null);
    }
  };

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const panel = isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-slate-50";
  const border = isDarkMode ? "border-slate-700" : "border-slate-200";
  const input = `rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 ${isDarkMode ? "border-slate-600 bg-slate-800 text-white" : "border-slate-300 bg-white text-slate-900"}`;
  const ghostButton = `inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`;
  const isToday = date === todayString();

  const totals = data?.totals || {};
  const cards = [
    { label: "Faces registered", value: `${totals.registered ?? 0} / ${totals.employees ?? 0}`, icon: UserCheck, tone: "emerald" },
    { label: "Successful scans", value: totals.successes ?? 0, icon: CheckCircle2, tone: "emerald" },
    { label: "Failed scans", value: totals.failures ?? 0, icon: XCircle, tone: "red" },
    { label: "Locked (3 failures)", value: totals.locked ?? 0, icon: Lock, tone: "amber" }
  ];
  const toneClass = {
    emerald: isDarkMode ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-100 text-emerald-700",
    red: isDarkMode ? "bg-red-500/15 text-red-300" : "bg-red-100 text-red-700",
    amber: isDarkMode ? "bg-amber-500/15 text-amber-300" : "bg-amber-100 text-amber-700"
  };

  return (
    <AppShell
      isDarkMode={isDarkMode}
      onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      title="Face Verification"
      subtitle={`Face registrations, daily scan attempts and ${data?.maxAttempts || 3}-attempt locks.`}
      icon={ScanFace}
      headerActions={(
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors disabled:opacity-60 ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200 hover:bg-slate-600" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
        </button>
      )}
    >
      <div className="space-y-5 p-5 md:p-6">
        {error && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`} role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </div>
        )}
        {notice && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`} role="status">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {notice}
          </div>
        )}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(({ label, value, icon, tone }) => {
            const CardIcon = icon;
            return (
            <div key={label} className={`flex items-center gap-3 rounded-xl border p-4 ${panel}`}>
              <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${toneClass[tone]}`}><CardIcon className="h-5 w-5" /></div>
              <div>
                <p className={`text-xs ${muted}`}>{label}</p>
                <p className={`text-xl font-bold tabular-nums ${strong}`}>{value}</p>
              </div>
            </div>
            );
          })}
        </section>

        <section className={`rounded-xl border ${border}`}>
          <div className={`flex flex-wrap items-center gap-2 border-b p-3 ${border}`}>
            <p className={`mr-auto flex items-center gap-2 text-sm font-semibold ${strong}`}><Users className="h-4 w-4" /> Employees</p>
            <input type="date" value={date} max={todayString()} onChange={(event) => setDate(event.target.value || todayString())} className={input} aria-label="Date" />
            <select value={filter} onChange={(event) => setFilter(event.target.value)} className={input} aria-label="Filter">
              {FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <div className="relative">
              <Search className={`pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 ${muted}`} />
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or ID" className={`${input} pl-8`} />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className={isDarkMode ? "bg-slate-900/60 text-slate-300" : "bg-slate-50 text-slate-600"}>
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Employee</th>
                  <th className="px-3 py-2 text-left font-semibold">Face</th>
                  <th className="px-3 py-2 text-left font-semibold">Attempts {isToday ? "today" : `on ${date}`}</th>
                  <th className="px-3 py-2 text-left font-semibold">Last scan</th>
                  <th className="px-3 py-2 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && !data ? (
                  <tr><td colSpan={5} className={`px-3 py-10 text-center ${muted}`}><LoaderCircle className="mx-auto h-5 w-5 animate-spin" /></td></tr>
                ) : employees.length === 0 ? (
                  <tr><td colSpan={5} className={`px-3 py-10 text-center ${muted}`}>No employees match.</td></tr>
                ) : employees.map((employee) => (
                  <tr key={employee.id} className={`border-t ${border}`}>
                    <td className="px-3 py-2.5">
                      <p className={`font-medium ${strong}`}>{employee.name}</p>
                      <p className={`text-xs ${muted}`}>ID {employee.employeeBiometricId || "—"} · {employee.department || "—"}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      {employee.registered ? (
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${toneClass.emerald}`}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Registered
                        </span>
                      ) : (
                        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${isDarkMode ? "bg-slate-700 text-slate-300" : "bg-slate-200 text-slate-600"}`}>
                          Not registered
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        {employee.locked ? (
                          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${toneClass.red}`}><Lock className="h-3.5 w-3.5" /> Failed – locked</span>
                        ) : (
                          <span className={`text-xs ${muted}`}>{employee.attemptsRemaining}/{employee.maxAttempts} left</span>
                        )}
                        <span className={`text-xs ${muted}`}>· {employee.successCount} ok · {employee.failedCount} failed</span>
                      </div>
                    </td>
                    <td className={`px-3 py-2.5 text-xs ${muted}`}>
                      {employee.lastAttempt ? `${formatClock12(employee.lastAttempt.time)} · ${employee.lastAttempt.result} (${employee.lastAttempt.source})` : "—"}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex justify-end gap-1.5">
                        {employee.locked && isToday && (
                          <button type="button" className={ghostButton} disabled={busyId === employee.id} onClick={() => runAction(employee, "unlock")}>
                            <Unlock className="h-3.5 w-3.5" /> Unlock
                          </button>
                        )}
                        {employee.registered && (
                          <button type="button" className={ghostButton} disabled={busyId === employee.id} onClick={() => runAction(employee, "reset")}>
                            <Trash2 className="h-3.5 w-3.5" /> Reset face
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className={`rounded-xl border ${border}`}>
          <p className={`border-b p-3 text-sm font-semibold ${border} ${strong}`}>Scan log</p>
          {(data?.log || []).length === 0 ? (
            <p className={`p-4 text-sm ${muted}`}>No face scans on this date.</p>
          ) : (
            <ul className={`max-h-96 divide-y overflow-y-auto ${isDarkMode ? "divide-slate-700" : "divide-slate-200"}`}>
              {data.log.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="flex items-center gap-2">
                    {entry.result === "success" ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : entry.result === "failed" ? <XCircle className="h-4 w-4 text-red-500" /> : <Unlock className="h-4 w-4 text-sky-500" />}
                    <span className={strong}>{entry.employeeName || "Unknown"}</span>
                    <span className={`text-xs ${muted}`}>
                      {entry.result === "success" && entry.punchSlot ? SLOT_LABELS[entry.punchSlot] : entry.reason || entry.result}
                      {typeof entry.distance === "number" ? ` · distance ${entry.distance.toFixed(3)}` : ""}
                    </span>
                  </span>
                  <span className={`text-xs tabular-nums ${muted}`}>{formatClock12(entry.time)} · {entry.source}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}
