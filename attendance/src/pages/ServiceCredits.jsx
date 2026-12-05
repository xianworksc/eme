import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, CheckCircle2, FileSearch, Hourglass, Info, Loader, Pencil, Plus, Printer, Search, Trash2, X } from "lucide-react";
import AppShell from "../components/AppShell";
import { getAuthUserFromToken } from "../utils/authSession";
import { DEPARTMENTS, formatDepartmentLabel } from "../utils/departments";
import { useOrganization } from "../utils/organization";
import { CATEGORY_LABELS, printPayslip } from "../utils/payroll";
import {
  DAY_TYPE_LABELS,
  DAY_TYPE_MULTIPLIERS,
  createCocEntry,
  deleteCocEntry,
  fetchCocSuggestions,
  fetchServiceCreditEmployees,
  fetchServiceCredits,
  formatDate,
  formatDateRange,
  formatDays,
  formatHours,
  updateCocEntry
} from "../utils/serviceCredits";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLabel = (value) => {
  const [year, month] = String(value || "").split("-");
  return MONTHS[Number(month) - 1] ? `${MONTHS[Number(month) - 1]} ${year}` : "";
};
const localToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const round2 = (value) => Math.round(Number(value) * 100) / 100;
/** Days from start to end, inclusive (the API computes the same). */
const daysBetween = (start, end) => {
  if (!start || !end || end < start) return 0;
  const toUtc = (value) => { const [y, m, d] = value.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((toUtc(end) - toUtc(start)) / 86400000) + 1;
};
const rangeLabel = (start, end) => formatDateRange(start, end);

const previousMonth = () => {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
};
const weekdayOf = (value) => {
  const [year, month, day] = String(value).split("-").map(Number);
  return new Date(year, month - 1, day).getDay();
};
// Day types offered in the overtime-hours form.
const HOURS_DAY_TYPES = ["workday", "rest_day", "holiday"];

// mode "range": dates earned + details (days computed).
// mode "hours": overtime date, type of day, hours rendered and office order.
const emptyForm = (mode = "range") => ({
  mode, id: null,
  startDate: "", endDate: "", details: "",
  workDate: "", dayType: "workday", hoursRendered: "", authority: "", activity: "", dayTypeTouched: false
});

/**
 * Service credits of government employees: Compensatory Overtime Credits
 * (COC) earned for authorized overtime and used as Compensatory Time-Off
 * (CTO), per CSC-DBM Joint Circular No. 2, s. 2004 (amended by JC 2-A, s. 2005).
 */
const USAGE_LABELS = { cto: "CTO", annual: "Vacation leave with pay", sick: "Sick leave with pay", emergency: "Emergency leave with pay", other: "Other leave with pay" };

export default function ServiceCredits() {
  const API = import.meta.env.VITE_API_URL;
  const authUser = getAuthUserFromToken();
  const role = String(authUser?.role || "").toLowerCase();
  const lockedOffice = role === "hr" ? String(authUser?.campus || "").toLowerCase() : "";
  const organization = useOrganization();
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem("theme");
    if (saved) return saved === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  const [office, setOffice] = useState(lockedOffice || "all");
  const [search, setSearch] = useState("");
  const [list, setList] = useState(null);
  const [loadingList, setLoadingList] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [certificateMonth, setCertificateMonth] = useState(null);
  const [dtrMonth, setDtrMonth] = useState(previousMonth());
  const [suggestions, setSuggestions] = useState(null);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      setList(await fetchServiceCreditEmployees(API, lockedOffice || office));
    } catch (err) {
      setError(err.message || "Failed to load employees.");
    } finally {
      setLoadingList(false);
    }
  }, [API, lockedOffice, office]);

  useEffect(() => { loadList(); }, [loadList]);

  const loadDetail = useCallback(async (id) => {
    if (!id) return;
    setLoadingDetail(true);
    try {
      setDetail(await fetchServiceCredits(API, id));
    } catch (err) {
      setError(err.message || "Failed to load service credits.");
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, [API]);

  const selectEmployee = (id) => {
    setSelectedId(id);
    setDetail(null);
    setForm(null);
    setSuggestions(null);
    setNotice("");
    setError("");
    loadDetail(id);
  };

  const employees = useMemo(() => list?.employees || [], [list]);
  const visibleEmployees = useMemo(() => {
    const query = search.trim().toLowerCase();
    return employees.filter((employee) => !query || `${employee.name} ${employee.biometricId}`.toLowerCase().includes(query));
  }, [employees, search]);
  const rules = list?.rules || detail?.rules || { monthlyCap: 40, balanceCap: 120, ctoMaxConsecutiveDays: 5 };
  const hoursPerDay = detail?.officialTime?.hoursPerDay || 8;
  // Settings ▸ Service Credits: how new service credits are entered.
  const entryMethod = list?.entryMethod || "date_range";
  const workDays = detail?.officialTime?.workDays || [1, 2, 3, 4, 5];
  const dayTypeFor = (date) => (date && !workDays.includes(weekdayOf(date)) ? "rest_day" : "workday");

  const setFormField = (field, value) => setForm((current) => {
    const next = { ...current, [field]: value };
    // A one-day service only needs the first date; keep the end on or after it.
    if (field === "startDate" && (!current.endDate || current.endDate < value)) next.endDate = value;
    if (field === "dayType") next.dayTypeTouched = true;
    // Weekend / day off follows the employee's official time unless HR chose
    // the type themselves (e.g. a holiday).
    if (field === "workDate" && !current.dayTypeTouched) next.dayType = dayTypeFor(value);
    return next;
  });

  const startForm = (values = {}) => {
    setNotice("");
    setError("");
    setForm({ ...emptyForm(values.mode || (entryMethod === "overtime_hours" ? "hours" : "range")), ...values });
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    let body;
    if (form.mode === "hours") {
      if (!form.workDate) return setError("Enter the date the overtime was rendered.");
      if (!(Number(form.hoursRendered) > 0)) return setError("Enter the hours of overtime rendered.");
      if (!form.authority.trim()) return setError("Enter the office order or authority for the overtime.");
      body = { workDate: form.workDate, dayType: form.dayType, hoursRendered: Number(form.hoursRendered), authority: form.authority, activity: form.activity };
    } else {
      if (!form.startDate || !form.endDate) return setError("Enter the dates the service credits were earned.");
      if (form.endDate < form.startDate) return setError("The end date cannot be before the start date.");
      if (!form.details.trim()) return setError("Enter the details of the service.");
      body = { startDate: form.startDate, endDate: form.endDate, details: form.details };
    }
    setSaving(true);
    try {
      const data = form.id ? await updateCocEntry(API, form.id, body) : await createCocEntry(API, { ...body, userId: selectedId });
      setDetail(data);
      setNotice(data.message);
      setForm(null);
      const savedFrom = body.workDate || body.startDate;
      const savedTo = body.endDate || body.workDate;
      setSuggestions((current) => current && { ...current, suggestions: current.suggestions.filter((item) => item.workDate < savedFrom || item.workDate > savedTo) });
      loadList();
    } catch (err) {
      setError(err.message || "Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (lot) => {
    if (!window.confirm(`Delete the service credits for ${rangeLabel(lot.workDate, lot.endDate)} (${formatHours(lot.granted)})?`)) return;
    setError("");
    setNotice("");
    try {
      const data = await deleteCocEntry(API, lot.id);
      setDetail(data);
      setNotice(data.message);
      if (form?.id === lot.id) setForm(null);
      loadList();
    } catch (err) {
      setError(err.message || "Failed to delete.");
    }
  };


  const checkDtr = async () => {
    setError("");
    setLoadingSuggestions(true);
    try {
      setSuggestions(await fetchCocSuggestions(API, selectedId, dtrMonth));
    } catch (err) {
      setError(err.message || "Failed to read the DTR.");
    } finally {
      setLoadingSuggestions(false);
    }
  };

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const body = isDarkMode ? "text-slate-300" : "text-slate-700";
  const card = `rounded-xl border ${isDarkMode ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-white"}`;
  const rule = isDarkMode ? "border-slate-700" : "border-slate-200";
  const labelClass = `mb-1 block text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-600"}`;
  const inputClass = `w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 ${isDarkMode ? "border-slate-600 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-900"}`;
  const primaryButton = "inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60";
  const secondaryButton = `inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-60 ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`;
  const warnText = isDarkMode ? "text-amber-300" : "text-amber-700";

  const employee = detail?.employee;
  const summary = detail?.summary;
  const lots = detail?.lots || [];
  const usages = detail?.usages || [];
  const formDays = form ? daysBetween(form.startDate, form.endDate) : 0;
  const previewCredit = form ? round2((Number(form.hoursRendered) || 0) * (DAY_TYPE_MULTIPLIERS[form.dayType] ?? 1)) : 0;
  // The monthly certificate lists overtime earned that month, not carried-over balances.
  const earnedLots = lots.filter((lot) => !lot.carriedOver);
  const lotMonths = [...new Set(earnedLots.map((lot) => lot.workDate.slice(0, 7)))].sort().reverse();
  const certificateLots = certificateMonth ? earnedLots.filter((lot) => lot.workDate.startsWith(certificateMonth)) : [];
  const certificateHours = round2(certificateLots.reduce((sum, lot) => sum + lot.granted, 0));

  return (
    <AppShell
      isDarkMode={isDarkMode}
      onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      title="Service Credits (COC / CTO)"
      subtitle="Compensatory overtime credits earned for authorized overtime, used as compensatory time-off with full pay."
      icon={Hourglass}
    >
      <div className="space-y-5 p-5 md:p-6">
        <section className={`${card} flex gap-3 p-4 text-sm`} aria-label="Service credit rules">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div className={body}>
            <p className={`font-semibold ${strong}`}>How service credits work (CSC-DBM Joint Circular No. 2, s. 2004, as amended by JC 2-A, s. 2005)</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5">
              {entryMethod === "overtime_hours" ? (
                <li>Overtime authorized by an office order earns COC: <strong>1 hour per hour</strong> on workdays, <strong>1.5 hours per hour</strong> on weekends, holidays and days off.</li>
              ) : (
                <li>Enter the <strong>dates the service credits were earned</strong> and the details of the service (activity, office order). Each day in the range is <strong>1 day of credit</strong>, counted automatically.</li>
              )}
              <li>At most <strong>{rules.monthlyCap} hours</strong> can be earned in a month and the balance can never be more than <strong>{rules.balanceCap} hours</strong>. Any COC above that is forfeited.</li>
              <li>
                COC is used as <strong>CTO</strong> (time-off with full pay) in half or whole days, up to {rules.ctoMaxConsecutiveDays} consecutive workdays. Record it in <Link to="/leaves" className="font-medium underline">Leave Tracking</Link> as &quot;Compensatory time-off (CTO)&quot;. Vacation, sick, emergency and other leave filed <strong>with pay</strong> is also paid from this balance; it cannot be filed with pay without enough credits. Payroll then counts those days as paid.
              </li>
              <li>COC must be used by the end of the year after it was earned, or it lapses. It cannot be converted to cash, added to vacation/sick leave, or used to cover tardiness or undertime.</li>
            </ol>
            <p className={`mt-1 text-xs ${muted}`}>Covers regular (permanent, temporary and casual) employees only. Job order and contract of service workers do not earn COC.</p>
            <p className={`mt-1 text-xs ${muted}`}>
              Entry method: <strong className={body}>{entryMethod === "overtime_hours" ? "Overtime hours (COC)" : "Date range (days)"}</strong> ·{" "}
              <Link to="/settings/service-credits" className="font-medium underline">Change in Settings</Link>
            </p>
          </div>
        </section>

        {error && (
          <div role="alert" className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`}>
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </div>
        )}
        {notice && (
          <div role="status" className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${isDarkMode ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {notice}
          </div>
        )}

        <div className="grid gap-5 xl:grid-cols-[21rem_minmax(0,1fr)]">
          <section className={`${card} flex max-h-[48rem] flex-col`} aria-label="Employees">
            <div className={`space-y-3 border-b p-4 ${rule}`}>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className={labelClass}>Office</span>
                  {lockedOffice ? (
                    <span className={`${inputClass} block truncate`}>{formatDepartmentLabel(lockedOffice)}</span>
                  ) : (
                    <select className={inputClass} value={office} onChange={(event) => setOffice(event.target.value)}>
                      <option value="all">All offices</option>
                      {DEPARTMENTS.map((department) => <option key={department.value} value={department.value}>{department.label}</option>)}
                    </select>
                  )}
                </label>
                <div>
                  <label htmlFor="service-credit-search" className={labelClass}>Search employee</label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input id="service-credit-search" className={`${inputClass} pl-8`} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or ID" />
                  </div>
                </div>
              </div>
              {list && (
                <p className={`text-xs ${muted}`}>
                  {employees.filter((item) => item.balance > 0).length} of {employees.length} with a COC balance · {formatHours(round2(employees.reduce((sum, item) => sum + item.balance, 0)))} in total
                </p>
              )}
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {loadingList && !list && <li className={`p-4 text-sm ${muted}`}><Loader className="mr-2 inline h-4 w-4 animate-spin" />Loading…</li>}
              {list && visibleEmployees.length === 0 && <li className={`p-4 text-sm ${muted}`}>No employees match.</li>}
              {visibleEmployees.map((item) => {
                const active = item.id === selectedId;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => selectEmployee(item.id)}
                      aria-current={active ? "true" : undefined}
                      className={`flex w-full items-center justify-between gap-3 border-b px-4 py-3 text-left text-sm transition-colors ${rule} ${active ? (isDarkMode ? "bg-emerald-500/15" : "bg-emerald-50") : (isDarkMode ? "hover:bg-slate-700/50" : "hover:bg-slate-50")}`}
                    >
                      <span className="min-w-0">
                        <span className={`block truncate font-medium ${strong}`}>{item.name}</span>
                        <span className={`block truncate text-xs ${muted}`}>{item.biometricId || "No ID"} · {CATEGORY_LABELS[item.category] || "Regular"} · {formatDepartmentLabel(item.office)}</span>
                      </span>
                      <span className="shrink-0 text-right text-xs">
                        {!item.covered ? (
                          <span className={muted}>Not covered</span>
                        ) : (
                          <>
                            <span className={`block font-semibold tabular-nums ${strong}`}>{formatHours(item.balance)}</span>
                            {item.expiringThisYear > 0 ? <span className={warnText}>{formatHours(item.expiringThisYear)} lapse Dec 31</span> : <span className={muted}>balance</span>}
                          </>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className={`${card} min-w-0`} aria-label="Service credits of the selected employee">
            {!selectedId ? (
              <div className={`p-10 text-center text-sm ${muted}`}>
                <Hourglass className="mx-auto mb-2 h-8 w-8 text-emerald-600" />
                Choose an employee to see their COC balance, record overtime and print certificates.
              </div>
            ) : loadingDetail && !detail ? (
              <div className={`p-10 text-center text-sm ${muted}`}><Loader className="mr-2 inline h-4 w-4 animate-spin" />Loading…</div>
            ) : employee ? (
              <div>
                <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 ${rule}`}>
                  <div className="min-w-0">
                    <h2 className={`text-lg font-semibold ${strong}`}>{employee.name}</h2>
                    <p className={`text-xs ${muted}`}>
                      {employee.biometricId || "No ID"} · {employee.position || "No position"} · {formatDepartmentLabel(employee.office)} · Official time: {detail.officialTime.label}
                    </p>
                  </div>
                  {employee.covered && !form && (
                    <button type="button" className={primaryButton} onClick={() => startForm()}>
                      <Plus className="h-4 w-4" /> Add service credits
                    </button>
                  )}
                </div>

                {!employee.covered ? (
                  <div className={`m-5 rounded-lg border p-4 text-sm ${isDarkMode ? "border-amber-500/30 bg-amber-500/10 text-amber-100" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
                    {CATEGORY_LABELS[employee.category] || employee.category} workers are not covered by CSC-DBM JC No. 2, s. 2004: they do not earn COC or take CTO. Overtime of job order and contract of service workers follows their contract.
                  </div>
                ) : (
                  <>
                    <dl className={`grid grid-cols-2 gap-px border-b ${rule} ${isDarkMode ? "bg-slate-700" : "bg-slate-200"} lg:grid-cols-4`}>
                      {[
                        ["Balance", formatDays(summary.balanceDays), `${formatHours(summary.balance)} · room for ${formatHours(summary.balanceRoom)} more`],
                        ["Earned this month", `${formatHours(summary.earnedThisMonth)} / ${rules.monthlyCap} h`, `${formatHours(summary.monthRoom)} more can be earned`],
                        ["Lapses on Dec 31", formatHours(summary.expiringThisYear), summary.expiringThisYear > 0 ? "use it as CTO before year-end" : "nothing lapses this year"],
                        ["Used (CTO and leave with pay)", formatHours(summary.used), `${formatHours(summary.expired)} lapsed · ${formatHours(summary.forfeited)} forfeited`]
                      ].map(([label, value, hint]) => (
                        <div key={label} className={`p-4 ${isDarkMode ? "bg-slate-800" : "bg-white"}`}>
                          <dt className={`text-xs font-medium uppercase tracking-wide ${muted}`}>{label}</dt>
                          <dd className={`mt-1 text-xl font-semibold tabular-nums ${label === "Lapses on Dec 31" && summary.expiringThisYear > 0 ? warnText : strong}`}>{value}</dd>
                          <dd className={`text-xs ${muted}`}>{hint}</dd>
                        </div>
                      ))}
                    </dl>

                    {summary.uncovered > 0 && (
                      <p role="alert" className={`border-b px-5 py-3 text-sm ${rule} ${warnText}`}>
                        {formatHours(summary.uncovered)} of CTO or leave with pay has no service credits behind it (credits were edited or deleted after the leave was approved). Review it in Leave Tracking.
                      </p>
                    )}

                    {form && (form.mode === "hours" ? (
                      <form onSubmit={handleSave} className={`space-y-4 border-b p-5 ${rule} ${isDarkMode ? "bg-slate-900/40" : "bg-slate-50"}`} aria-label={form.id ? "Edit COC" : "Add service credits (overtime hours)"}>
                        <div className="flex items-center justify-between">
                          <h3 className={`font-semibold ${strong}`}>{form.id ? "Edit service credits (overtime hours)" : "Add service credits (overtime hours)"}</h3>
                          <button type="button" className={`rounded-md p-1 ${muted} hover:bg-slate-500/10`} onClick={() => setForm(null)} aria-label="Close form"><X className="h-4 w-4" /></button>
                        </div>
                        <div className="grid gap-4 md:grid-cols-3">
                          <label className="block">
                            <span className={labelClass}>Date of overtime</span>
                            <input type="date" className={inputClass} value={form.workDate} max={localToday()} onChange={(event) => setFormField("workDate", event.target.value)} required />
                          </label>
                          <label className="block">
                            <span className={labelClass}>Type of day</span>
                            <select className={inputClass} value={form.dayType} onChange={(event) => setFormField("dayType", event.target.value)}>
                              {[...new Set([...HOURS_DAY_TYPES, form.dayType])].map((id) => <option key={id} value={id}>{DAY_TYPE_LABELS[id] || id} · ×{DAY_TYPE_MULTIPLIERS[id] ?? 1}</option>)}
                            </select>
                          </label>
                          <label className="block">
                            <span className={labelClass}>Overtime hours rendered</span>
                            <input type="number" min="0.25" max="24" step="0.25" className={inputClass} value={form.hoursRendered} onChange={(event) => setFormField("hoursRendered", event.target.value)} placeholder="e.g. 3" required />
                          </label>
                          <label className="block md:col-span-1">
                            <span className={labelClass}>Office order / authority</span>
                            <input className={inputClass} value={form.authority} maxLength={120} onChange={(event) => setFormField("authority", event.target.value)} placeholder="e.g. OO No. 2026-114" required />
                          </label>
                          <label className="block md:col-span-2">
                            <span className={labelClass}>Activity (optional)</span>
                            <input className={inputClass} value={form.activity} maxLength={500} onChange={(event) => setFormField("activity", event.target.value)} placeholder="e.g. Typhoon relief operations" />
                          </label>
                        </div>
                        <p className={`text-sm ${body}`}>
                          {form.hoursRendered ? (
                            <>= <strong className={strong}>{formatHours(previewCredit)}</strong> of COC ({form.hoursRendered} h × {DAY_TYPE_MULTIPLIERS[form.dayType]}). </>
                          ) : null}
                          <span className={muted}>Anything above {rules.monthlyCap} h this month or a {rules.balanceCap} h balance is forfeited.</span>
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button type="submit" className={primaryButton} disabled={saving}>
                            {saving ? <Loader className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} {form.id ? "Save changes" : "Add service credits"}
                          </button>
                          <button type="button" className={secondaryButton} onClick={() => setForm(null)}>Cancel</button>
                        </div>
                      </form>
                    ) : (
                      <form onSubmit={handleSave} className={`space-y-4 border-b p-5 ${rule} ${isDarkMode ? "bg-slate-900/40" : "bg-slate-50"}`} aria-label={form.id ? "Edit service credits" : "Add service credits"}>
                        <div className="flex items-center justify-between">
                          <h3 className={`font-semibold ${strong}`}>{form.id ? "Edit service credits" : "Add service credits"}</h3>
                          <button type="button" className={`rounded-md p-1 ${muted} hover:bg-slate-500/10`} onClick={() => setForm(null)} aria-label="Close form"><X className="h-4 w-4" /></button>
                        </div>
                        <div className="grid gap-4 sm:grid-cols-3">
                          <label className="block">
                            <span className={labelClass}>Earned from</span>
                            <input type="date" className={inputClass} value={form.startDate} max={localToday()} onChange={(event) => setFormField("startDate", event.target.value)} required />
                          </label>
                          <label className="block">
                            <span className={labelClass}>Earned until</span>
                            <input type="date" className={inputClass} value={form.endDate} min={form.startDate || undefined} max={localToday()} onChange={(event) => setFormField("endDate", event.target.value)} required />
                          </label>
                          <div>
                            <span className={labelClass} id="service-credit-days-label">Number of days</span>
                            <p aria-labelledby="service-credit-days-label" className={`rounded-lg border px-3 py-2 text-sm font-semibold tabular-nums ${isDarkMode ? "border-slate-600 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-900"}`}>
                              {formDays > 0 ? formatDays(formDays) : "—"}
                              {formDays > 0 && <span className={`ml-1 font-normal ${muted}`}>({formatHours(formDays * hoursPerDay)})</span>}
                            </p>
                          </div>
                          <label className="block sm:col-span-3">
                            <span className={labelClass}>Details of the service</span>
                            <textarea rows={3} className={inputClass} value={form.details} maxLength={500} onChange={(event) => setFormField("details", event.target.value)} placeholder="e.g. Election duty at Brgy. Poblacion, per Office Order No. 2026-130" required />
                          </label>
                        </div>
                        <p className={`text-sm ${muted}`}>
                          Days are counted automatically: every day from the first to the last date earned is 1 day of service credit ({formatHours(hoursPerDay)}, the employee&apos;s official hours a day).
                          {" "}Credits above {rules.monthlyCap} h in a month or a {rules.balanceCap} h balance are forfeited.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button type="submit" className={primaryButton} disabled={saving}>
                            {saving ? <Loader className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} {form.id ? "Save changes" : "Add service credits"}
                          </button>
                          <button type="button" className={secondaryButton} onClick={() => setForm(null)}>Cancel</button>
                        </div>
                      </form>
                    ))}

                    {entryMethod === "overtime_hours" && (
                      <div className={`space-y-3 border-b p-5 ${rule}`}>
                        <div className="flex flex-wrap items-end gap-3">
                          <div className="min-w-0 flex-1">
                            <h3 className={`font-semibold ${strong}`}>Find overtime in the DTR</h3>
                            <p className={`text-xs ${muted}`}>Lists rest-day work and time after official time in the uploaded attendance. Record only overtime that had an office order.</p>
                          </div>
                          <label className="block">
                            <span className={labelClass}>Month</span>
                            <input type="month" className={inputClass} value={dtrMonth} max={localToday().slice(0, 7)} onChange={(event) => event.target.value && setDtrMonth(event.target.value)} />
                          </label>
                          <button type="button" className={secondaryButton} onClick={checkDtr} disabled={loadingSuggestions}>
                            {loadingSuggestions ? <Loader className="h-4 w-4 animate-spin" /> : <FileSearch className="h-4 w-4" />} Check DTR
                          </button>
                        </div>
                        {suggestions && (
                          suggestions.suggestions.length === 0 ? (
                            <p className={`text-sm ${muted}`}>{suggestions.message || `No overtime found in the ${monthLabel(suggestions.month)} DTR that isn't recorded yet.`}</p>
                          ) : (
                            <ul className={`divide-y rounded-lg border text-sm ${rule} ${isDarkMode ? "divide-slate-700" : "divide-slate-200"}`}>
                              {suggestions.suggestions.map((item) => (
                                <li key={item.workDate} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                                  <span className="min-w-0">
                                    <span className={`font-medium ${strong}`}>{formatDate(item.workDate, { weekday: "short", month: "short", day: "numeric" })}</span>
                                    <span className={muted}> · {item.arrival || "?"}–{item.departure || "?"} · {item.note}</span>
                                    <span className={`block text-xs ${muted}`}>{formatHours(item.hoursRendered)} {item.dayType === "workday" ? "overtime" : "on a rest day"} → {formatHours(item.creditHours)} COC</span>
                                  </span>
                                  <button type="button" className={secondaryButton} onClick={() => startForm({ mode: "hours", workDate: item.workDate, dayType: item.dayType, hoursRendered: String(item.hoursRendered), dayTypeTouched: true })}>
                                    Use
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )
                        )}
                      </div>
                    )}

                    {/* COC ledger */}
                    <div className="p-5">
                      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
                        <h3 className={`font-semibold ${strong}`}>Service credits earned</h3>
                        {lotMonths.length > 0 && (
                          <div className="flex items-end gap-2">
                            <label className="block">
                              <span className={labelClass}>Certificate of COC Earned</span>
                              <select className={inputClass} value={certificateMonth || ""} onChange={(event) => setCertificateMonth(event.target.value || null)}>
                                <option value="">Choose month…</option>
                                {lotMonths.map((month) => <option key={month} value={month}>{monthLabel(month)}</option>)}
                              </select>
                            </label>
                          </div>
                        )}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[34rem] text-sm">
                          <thead>
                            <tr className={`border-b text-left text-xs uppercase tracking-wide ${muted} ${rule}`}>
                              <th className="py-2 pr-3">Date</th>
                              <th className="px-3 py-2 text-right">Rendered</th>
                              <th className="px-3 py-2 text-right">Credit</th>
                              <th className="px-3 py-2 text-right">Used</th>
                              <th className="px-3 py-2 text-right">Left</th>
                              <th className="px-3 py-2"><span className="sr-only">Actions</span></th>
                            </tr>
                          </thead>
                          <tbody>
                            {lots.length === 0 && <tr><td colSpan={6} className={`py-6 text-center ${muted}`}>No service credits recorded yet.</td></tr>}
                            {[...lots].reverse().map((lot) => (
                              <tr key={lot.id} className={`border-b align-top ${rule}`}>
                                <td className="py-2.5 pr-3">
                                  <p className={`whitespace-nowrap font-medium ${strong}`}>{rangeLabel(lot.workDate, lot.endDate)}</p>
                                  <p className={`text-xs ${muted}`}>
                                    {lot.dayType === "service_days" ? "" : `${DAY_TYPE_LABELS[lot.dayType] || lot.dayType} · `}
                                    {[lot.authority, lot.activity].filter(Boolean).join(" · ")}
                                  </p>
                                </td>
                                <td className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${body}`}>{lot.days !== null && lot.days !== undefined ? formatDays(lot.days) : lot.carriedOver ? "carried over" : `${formatHours(lot.hoursRendered)} ×${lot.multiplier}`}</td>
                                <td className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${strong}`}>
                                  {formatHours(lot.granted)}
                                  {lot.forfeited > 0 && <span className={`block text-xs ${warnText}`} title={lot.forfeitReason}>{formatHours(lot.forfeited)} forfeited</span>}
                                </td>
                                <td className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${body}`}>{lot.used ? formatHours(lot.used) : "—"}</td>
                                <td className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums font-semibold ${strong}`}>
                                  {lot.lapsed ? <span className={muted}>lapsed</span> : formatHours(lot.remaining)}
                                  <span className={`block text-xs font-normal ${muted}`}>{lot.lapsed ? "on" : "until"} {formatDate(lot.expiresOn)}</span>
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="flex justify-end gap-1">
                                    <button type="button" className={`rounded-md p-1.5 ${muted} hover:bg-slate-500/10`} onClick={() => startForm(lot.dayType === "service_days"
                                      ? { mode: "range", id: lot.id, startDate: lot.workDate, endDate: lot.endDate || lot.workDate, details: [lot.authority, lot.activity].filter(Boolean).join(" · ") }
                                      : { mode: "hours", id: lot.id, workDate: lot.workDate, dayType: lot.dayType, hoursRendered: String(lot.hoursRendered), authority: lot.authority, activity: lot.activity, dayTypeTouched: true })} aria-label={`Edit service credits of ${lot.workDate}`}><Pencil className="h-4 w-4" /></button>
                                    <button type="button" className="rounded-md p-1.5 text-red-600 hover:bg-red-500/10" onClick={() => handleDelete(lot)} aria-label={`Delete service credits of ${lot.workDate}`}><Trash2 className="h-4 w-4" /></button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="mb-3 mt-6 flex flex-wrap items-center justify-between gap-2">
                        <h3 className={`font-semibold ${strong}`}>Used: CTO and leave with pay</h3>
                        <Link to="/leaves" className={`text-sm font-medium underline ${isDarkMode ? "text-emerald-300" : "text-emerald-700"}`}>File leave in Leave Tracking</Link>
                      </div>
                      {usages.length === 0 ? (
                        <p className={`text-sm ${muted}`}>No CTO or leave with pay yet.</p>
                      ) : (
                        <ul className={`divide-y rounded-lg border text-sm ${rule} ${isDarkMode ? "divide-slate-700" : "divide-slate-200"}`}>
                          {[...usages].reverse().map((usage) => (
                            <li key={usage.leaveId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                              <span>
                                <span className={`font-medium ${strong}`}>{USAGE_LABELS[usage.leaveType] || "CTO"}</span>
                                <span className={muted}> · {formatDate(usage.startDate)}{usage.endDate !== usage.startDate ? ` – ${formatDate(usage.endDate)}` : ""} · {usage.days} day{usage.days === 1 ? "" : "s"}{usage.reason ? ` · ${usage.reason}` : ""}</span>
                              </span>
                              <span className="text-right">
                                <span className={`font-semibold tabular-nums ${strong}`}>{formatHours(usage.hours)}</span>
                                <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-medium ${usage.status === "approved" ? (isDarkMode ? "bg-emerald-500/15 text-emerald-200" : "bg-emerald-100 text-emerald-800") : (isDarkMode ? "bg-amber-500/15 text-amber-200" : "bg-amber-100 text-amber-800")}`}>{usage.status === "approved" ? "Approved" : "Pending"}</span>
                                {usage.uncovered > 0 && <span className={`block text-xs ${warnText}`}>{formatHours(usage.uncovered)} not covered by service credits</span>}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </div>
            ) : null}
          </section>
        </div>
      </div>

      {certificateMonth && employee && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 sm:items-center">
          <div role="dialog" aria-modal="true" aria-label="Certificate of COC Earned" className={`relative w-full max-w-2xl rounded-2xl border p-5 shadow-2xl ${isDarkMode ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-white"}`}>
            <div className="payslip-no-print mb-3 flex justify-end gap-2">
              <button type="button" className={primaryButton} onClick={printPayslip}><Printer className="h-4 w-4" /> Print</button>
              <button type="button" className={secondaryButton} onClick={() => setCertificateMonth(null)}><X className="h-4 w-4" /> Close</button>
            </div>
            <div className="payslip-document rounded-lg bg-white p-8 text-black">
              <div className="text-center">
                <p className="text-xs">Republic of the Philippines</p>
                <p className="font-serif text-lg font-bold uppercase">{organization.name}</p>
                {organization.address && <p className="text-xs">{organization.address}</p>}
                <p className="mt-6 text-lg font-bold tracking-wide">CERTIFICATE OF COC EARNED</p>
                <p className="text-sm">{monthLabel(certificateMonth)}</p>
              </div>
              <p className="mt-6 text-sm leading-7">
                This certificate entitles <strong className="uppercase">{employee.name}</strong>{employee.position ? `, ${employee.position}` : ""}, {formatDepartmentLabel(employee.office)}, to{" "}
                <strong>{certificateHours} hours</strong> of Compensatory Overtime Credits earned in {monthLabel(certificateMonth)}.
              </p>
              <table className="mt-4 w-full border-collapse text-xs">
                <thead>
                  <tr>
                    {["Date(s)", "Details", "Days", "Credit (hours)"].map((heading) => <th key={heading} className="border border-black px-2 py-1 text-left">{heading}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {certificateLots.map((lot) => (
                    <tr key={lot.id}>
                      <td className="border border-black px-2 py-1">{rangeLabel(lot.workDate, lot.endDate)}</td>
                      <td className="border border-black px-2 py-1">{[lot.authority, lot.activity].filter(Boolean).join(" · ")}</td>
                      <td className="border border-black px-2 py-1 text-right">{lot.days ?? `${lot.hoursRendered} h ×${lot.multiplier}`}</td>
                      <td className="border border-black px-2 py-1 text-right">{lot.granted}{lot.forfeited > 0 ? ` (${lot.forfeited} forfeited)` : ""}</td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={3} className="border border-black px-2 py-1 text-right font-bold">Total</td>
                    <td className="border border-black px-2 py-1 text-right font-bold">{certificateHours}</td>
                  </tr>
                </tbody>
              </table>
              <div className="mt-12 grid grid-cols-2 gap-8 text-sm">
                <div>
                  <p>Date issued: ______________________</p>
                  <p className="mt-2">Valid until: <strong>{formatDate(`${Number(certificateMonth.slice(0, 4)) + 1}-12-31`)}</strong></p>
                </div>
                <div className="text-center">
                  <div className="mt-6 border-t border-black pt-1">Signature over printed name</div>
                  <p className="font-semibold">Head of Office</p>
                </div>
              </div>
              <p className="mt-8 text-[10px] leading-4">
                CSC-DBM Joint Circular No. 2, s. 2004, as amended by JC No. 2-A, s. 2005. COC may be used as compensatory time-off in blocks of 4 or 8 hours until the date above. It is not convertible to cash and cannot be used to offset tardiness or undertime.
              </p>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
