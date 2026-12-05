import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CalendarDays, Check, Clock3, LoaderCircle, LogOut, Menu, Plus, Search, Trash2, X } from "lucide-react";
import { clearAuthSession, getAuthToken, getAuthUserFromToken } from "../utils/authSession";
import SidebarBranding from "../components/SidebarBranding";
import SidebarNav from "../components/SidebarNav";
import { chargesServiceCredits, checkLeaveCredits, fetchServiceCredits, fetchWellnessBalance, formatDays, formatHours } from "../utils/serviceCredits";

const LEAVE_TYPES = [
  ["annual", "Annual leave"], ["sick", "Sick leave"], ["emergency", "Emergency leave"],
  ["maternity", "Maternity leave"], ["paternity", "Paternity leave"], ["cto", "Compensatory time-off (CTO)"], ["wellness", "Wellness leave"], ["other", "Other"]
];

const formatDate = (value) => {
  if (!value) return "—";
  const [year, month, day] = String(value).slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
};

export default function LeaveManagement() {
  const API = import.meta.env.VITE_API_URL;
  const token = getAuthToken();
  const navigate = useNavigate();
  const authUser = getAuthUserFromToken();
  const role = authUser?.role || "hr";
  const currentDate = new Date();
  const [month, setMonth] = useState(`${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, "0")}`);
  const [employees, setEmployees] = useState([]);
  const [leaves, setLeaves] = useState([]);
  // Pending leave in any month (e.g. wellness leave employees applied for).
  const [pendingLeaves, setPendingLeaves] = useState([]);
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("all");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [form, setForm] = useState({
    userId: "", leaveType: "annual", status: "approved", payType: "with_pay", startDayFraction: 1, endDayFraction: 1, startDate: "", endDate: "", reason: ""
  });

  // Service credit balance of the chosen employee while a CTO or a leave with
  // pay (paid from service credits) is being entered.
  const usesCredits = chargesServiceCredits(form);
  const [cocBalance, setCocBalance] = useState(null);
  useEffect(() => {
    if (!usesCredits || !form.userId) {
      setCocBalance(null);
      return undefined;
    }
    let cancelled = false;
    setCocBalance({ loading: true });
    fetchServiceCredits(API, form.userId)
      .then((data) => { if (!cancelled) setCocBalance({ covered: data.employee.covered, balance: data.summary.balance, hoursPerDay: data.officialTime.hoursPerDay, expiring: data.summary.expiringThisYear }); })
      .catch((err) => { if (!cancelled) setCocBalance({ error: err.message }); });
    return () => { cancelled = true; };
  }, [API, usesCredits, form.userId]);

  // Before saving, check that the service credits cover the chosen dates.
  const [creditCheck, setCreditCheck] = useState(null);
  const { userId: checkUserId, leaveType: checkType, payType: checkPay, startDate: checkStart, endDate: checkEnd, startDayFraction: checkStartFraction, endDayFraction: checkEndFraction, status: checkStatus } = form;
  useEffect(() => {
    if (!usesCredits || !checkUserId || !checkStart || checkStatus === "rejected" || (checkEnd && checkEnd < checkStart)) {
      setCreditCheck(null);
      return undefined;
    }
    let cancelled = false;
    setCreditCheck({ loading: true });
    const timer = setTimeout(() => {
      checkLeaveCredits(API, {
        userId: checkUserId, leaveType: checkType, payType: checkPay, startDate: checkStart, endDate: checkEnd || checkStart,
        startDayFraction: checkStartFraction, endDayFraction: checkEndFraction, status: checkStatus
      })
        .then((data) => { if (!cancelled) setCreditCheck(data); })
        .catch((err) => { if (!cancelled) setCreditCheck({ error: err.message }); });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [API, usesCredits, checkUserId, checkType, checkPay, checkStart, checkEnd, checkStartFraction, checkEndFraction, checkStatus]);
  const creditsBlocked = Boolean(creditCheck && !creditCheck.loading && !creditCheck.error && creditCheck.charged && !creditCheck.ok);
  const switchToWithoutPay = form.leaveType !== "cto" && creditsBlocked;

  // Wellness leave left in the year of the start date (5 days a year).
  const wellnessYear = (form.startDate || new Date().toISOString()).slice(0, 4);
  const [wellness, setWellness] = useState(null);
  useEffect(() => {
    if (form.leaveType !== "wellness" || !form.userId) {
      setWellness(null);
      return undefined;
    }
    let cancelled = false;
    setWellness({ loading: true });
    fetchWellnessBalance(API, form.userId, wellnessYear)
      .then((data) => { if (!cancelled) setWellness(data.wellness); })
      .catch((err) => { if (!cancelled) setWellness({ error: err.message }); });
    return () => { cancelled = true; };
  }, [API, form.leaveType, form.userId, wellnessYear]);

  const requestHeaders = useMemo(() => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" }), [token]);

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError("");
    try {
      const [employeeResponse, leaveResponse, pendingResponse] = await Promise.all([
        fetch(`${API}/api/attendance/employees`, { cache: "no-store", headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API}/api/leaves?month=${encodeURIComponent(month)}`, { cache: "no-store", headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API}/api/leaves?status=pending`, { cache: "no-store", headers: { Authorization: `Bearer ${token}` } })
      ]);
      const [employeeData, leaveData, pendingData] = await Promise.all([employeeResponse.json(), leaveResponse.json(), pendingResponse.json().catch(() => ({}))]);
      setPendingLeaves(pendingResponse.ok ? [...(pendingData.leaves || [])].sort((a, b) => String(a.startDate).localeCompare(String(b.startDate))) : []);
      if (!employeeResponse.ok) throw new Error(employeeData.message || "Unable to load employees.");
      if (!leaveResponse.ok) throw new Error(leaveData.message || "Unable to load leave records.");
      setEmployees(employeeData.employees || []);
      setLeaves(leaveData.leaves || []);
      setForm((current) => ({ ...current, userId: current.userId || String(employeeData.employees?.[0]?.id || "") }));
    } catch (loadError) {
      setError(loadError.message || "Unable to load leave records.");
    } finally {
      setLoading(false);
    }
  }, [API, month, token]);

  useEffect(() => { loadData(); }, [loadData]);

  const departments = useMemo(() => [...new Set(employees.map((employee) => employee.department || "Unassigned"))].sort(), [employees]);
  const visibleLeaves = useMemo(() => {
    const query = search.trim().toLowerCase();
    return leaves.filter((leave) => {
      if (department !== "all" && (leave.department || "Unassigned") !== department) return false;
      return !query || `${leave.employeeName} ${leave.employeeEmail} ${leave.leaveType} ${leave.reason}`.toLowerCase().includes(query);
    });
  }, [department, leaves, search]);
  const approvedCount = leaves.filter((leave) => leave.status === "approved").length;
  const pendingCount = leaves.filter((leave) => leave.status === "pending").length;
  const daysInMonth = useMemo(() => {
    const [year, monthNumber] = month.split("-").map(Number);
    return new Date(year, monthNumber, 0).getDate();
  }, [month]);
  const timelineDays = useMemo(() => Array.from({ length: daysInMonth }, (_, index) => index + 1), [daysInMonth]);

  const submitLeave = async (event) => {
    event.preventDefault();
    if (creditsBlocked) {
      setError(creditCheck.message);
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`${API}/api/leaves`, {
        method: "POST", headers: requestHeaders, body: JSON.stringify(form)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to save leave record.");
      setNotice(data.message || "Leave record added.");
      setForm((current) => ({ ...current, startDate: "", endDate: "", reason: "" }));
      await loadData();
    } catch (saveError) {
      setError(saveError.message || "Unable to save leave record.");
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (leave, status) => {
    setError("");
    setNotice("");
    try {
      const response = await fetch(`${API}/api/leaves/${leave.id}`, {
        method: "PUT", headers: requestHeaders, body: JSON.stringify({ status })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to update leave record.");
      setNotice(data.message || "Leave record updated.");
      await loadData();
    } catch (updateError) {
      setError(updateError.message || "Unable to update leave record.");
    }
  };

  const deleteLeave = async (leave) => {
    if (!window.confirm(`Delete the leave record for ${leave.employeeName}?`)) return;
    setError("");
    setNotice("");
    try {
      const response = await fetch(`${API}/api/leaves/${leave.id}`, { method: "DELETE", headers: requestHeaders });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Unable to delete leave record.");
      setNotice(data.message || "Leave record deleted.");
      await loadData();
    } catch (deleteError) {
      setError(deleteError.message || "Unable to delete leave record.");
    }
  };

  const logout = () => { clearAuthSession(); navigate("/"); };

  return (
    <div className="ui-shell min-h-screen bg-slate-100 p-3 text-slate-800 md:p-4">
      {isSidebarOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button type="button" aria-label="Close menu" className="absolute inset-0 bg-slate-950/50" onClick={() => setIsSidebarOpen(false)} />
          <aside className="ui-sidebar absolute inset-y-0 left-0 w-80 max-w-[88vw] overflow-y-auto border-r border-slate-200 bg-white shadow-2xl">
            <div className="border-b border-slate-200 bg-gradient-to-br from-green-50 via-white to-amber-50 px-4 py-4">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1"><SidebarBranding /></div>
                <button type="button" onClick={() => setIsSidebarOpen(false)} className="rounded-xl border border-slate-300 p-2 text-slate-700 hover:bg-slate-100" aria-label="Close menu"><X className="h-4 w-4" /></button>
              </div>
            </div>
            <SidebarNav role={role} onNavigate={() => setIsSidebarOpen(false)} className="p-4" />
            <button type="button" onClick={logout} className="mx-4 mb-4 inline-flex w-[calc(100%-2rem)] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 font-medium text-white hover:bg-slate-800"><LogOut className="h-4 w-4" />Logout</button>
          </aside>
        </div>
      )}

      <div className="ui-layout mx-auto grid max-w-7xl grid-cols-1 items-start gap-4 md:grid-cols-[288px_minmax(0,1fr)]">
        <aside className="ui-sidebar sticky top-4 hidden h-[calc(100vh-2rem)] max-h-[calc(100vh-2rem)] self-start overflow-y-auto rounded-3xl border border-slate-200 bg-white shadow-sm md:block">
          <div className="border-b border-slate-200 bg-gradient-to-br from-green-50 via-white to-amber-50 px-4 py-4">
            <SidebarBranding />
          </div>
          <div className="p-4">
            <SidebarNav role={role} />
            <button type="button" onClick={logout} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 font-medium text-white hover:bg-slate-800"><LogOut className="h-4 w-4" />Logout</button>
          </div>
        </aside>

      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-4 px-1 py-1">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setIsSidebarOpen(true)} aria-label="Open menu" className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 shadow-sm md:hidden"><Menu className="h-5 w-5" /></button>
            <CalendarDays className="h-9 w-9 shrink-0 text-teal-600" />
            <div><h1 className="text-3xl font-bold tracking-tight text-slate-900">Leave Tracking</h1><p className="mt-1 text-sm text-slate-600">Approved leave dates are excluded from unexpected absence forecasting.</p></div>
          </div>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-600">Month<input type="month" value={month} onChange={(event) => { if (event.target.value) setMonth(event.target.value); }} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm shadow-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100" /></label>
          </div>
        </header>

        <main className="ui-main px-1 pb-1">
          {(error || notice) && <div className={`mb-4 rounded-xl border px-4 py-3 text-sm ${error ? "border-rose-200 bg-rose-50 text-rose-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`} role={error ? "alert" : "status"}>{error || notice}</div>}

          <div className="mb-4 flex flex-wrap gap-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm"><span className="text-sm font-bold text-teal-700">{approvedCount}</span><span className="text-slate-600">Approved leave records</span></div>
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm"><span className="text-sm font-bold text-orange-600">{pendingCount}</span><span className="text-slate-600">Pending review</span></div>
          </div>

          {pendingLeaves.length > 0 && (
            <section className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm sm:p-5" aria-labelledby="pending-requests-heading">
              <h2 id="pending-requests-heading" className="text-sm font-bold text-amber-900">Requests waiting for approval ({pendingLeaves.length})</h2>
              <p className="mt-0.5 text-sm text-amber-800">Every pending leave, in any month. Wellness leave employees apply for in their portal shows up here.</p>
              <ul className="mt-3 divide-y divide-amber-200 rounded-xl border border-amber-200 bg-white">
                {pendingLeaves.map((leave) => (
                  <li key={leave.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-800">{leave.employeeName} <span className="font-normal text-slate-500">· {leave.department || "Unassigned"}</span>{leave.selfFiled && <span className="ml-2 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800">Applied in portal</span>}</p>
                      <p className="text-sm text-slate-600">{LEAVE_TYPES.find(([value]) => value === leave.leaveType)?.[1] || leave.leaveType} · {formatDate(leave.startDate)}{String(leave.endDate).slice(0, 10) !== String(leave.startDate).slice(0, 10) ? ` to ${formatDate(leave.endDate)}` : ""}{Number(leave.startDayFraction) < 1 || Number(leave.endDayFraction) < 1 ? " · half day" : ""} · filed {formatDate(String(leave.createdAt || "").slice(0, 10))}</p>
                      {leave.reason && <p className="truncate text-sm text-slate-500">{leave.reason}</p>}
                    </div>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => updateStatus(leave, "approved")} className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-teal-700"><Check className="h-4 w-4" />Approve</button>
                      <button type="button" onClick={() => updateStatus(leave, "rejected")} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-100"><X className="h-4 w-4" />Reject</button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0 space-y-4">
              <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <h2 className="mb-3 text-sm font-bold">{new Date(`${month}-01T00:00:00`).toLocaleDateString(undefined, { month: "long" })} timeline</h2>
                <div className="overflow-x-auto"><div className="min-w-[620px]">
                  <div className="grid grid-cols-[112px_minmax(0,1fr)] items-center gap-2 border-b border-slate-100 pb-2"><span /><div className="grid text-xs text-slate-500" style={{ gridTemplateColumns: `repeat(${daysInMonth}, minmax(0, 1fr))` }}>{timelineDays.map((day) => <span key={day} className="text-center">{day}</span>)}</div></div>
                  {loading ? <div className="py-7 text-center text-sm text-slate-500"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />Loading leave records...</div> : visibleLeaves.length === 0 ? <div className="py-7 text-center text-sm text-slate-500">No leave records for this month.</div> : <div className="divide-y divide-slate-100">{visibleLeaves.slice(0, 8).map((leave) => {
                    const startMonth = String(leave.startDate).slice(0, 7);
                    const endMonth = String(leave.endDate || leave.startDate).slice(0, 7);
                    const startDay = startMonth < month ? 1 : Math.max(1, Number(String(leave.startDate).slice(8, 10)) || 1);
                    const endDay = endMonth > month ? daysInMonth : Math.min(daysInMonth, Number(String(leave.endDate || leave.startDate).slice(8, 10)) || startDay);
                    const left = ((startDay - 1) / daysInMonth) * 100;
                    const width = (Math.max(1, endDay - startDay + 1) / daysInMonth) * 100;
                    const leaveLabel = LEAVE_TYPES.find(([value]) => value === leave.leaveType)?.[1] || leave.leaveType;
                    return <div key={leave.id} className="grid grid-cols-[112px_minmax(0,1fr)] items-center gap-2 py-2.5"><div className="min-w-0"><p className="truncate text-sm font-semibold">{leave.employeeName}</p><p className="truncate text-sm text-slate-500">{leave.department || "Unassigned"}</p></div><div className="relative h-6 rounded-md bg-slate-50"><div className={`absolute inset-y-0 flex min-w-10 items-center overflow-hidden rounded-md px-2 text-xs font-semibold text-white ${leave.status === "approved" ? "bg-teal-700" : leave.status === "pending" ? "bg-amber-500" : "bg-rose-500"}`} style={{ left: `${left}%`, width: `${width}%` }} title={`${leaveLabel}: ${formatDate(leave.startDate)} - ${formatDate(leave.endDate)}`}>{leaveLabel.split(" ")[0]} · {startDay}-{endDay}</div></div></div>;
                  })}</div>}
                </div></div>
              </section>
            <section className="min-w-0 rounded-[26px] border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="text-lg font-bold">Leave records</h2>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <label className="block"><span className="mb-1 block text-xs font-medium text-slate-600">Department</span><select value={department} onChange={(event) => setDepartment(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm"><option value="all">All departments</option>{departments.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
                  <div><label htmlFor="leave-management-search" className="mb-1 block text-xs font-medium text-slate-600">Search employee</label><div className="relative"><Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" /><input id="leave-management-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search employee..." className="w-full rounded-lg border border-slate-200 py-2 pl-8 pr-3 text-sm outline-none focus:border-teal-500 sm:w-44" /></div></div>
                </div>
              </div>
              <div className="hidden overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-sky-50 text-sm uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-3">Employee</th><th className="px-3 py-3">Leave type</th><th className="px-3 py-3">Dates</th><th className="px-3 py-3">Pay</th><th className="px-3 py-3">Status</th><th className="px-3 py-3">Actions</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {loading ? <tr><td colSpan="5" className="px-4 py-10 text-center text-slate-500"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />Loading leave records…</td></tr> : visibleLeaves.length === 0 ? <tr><td colSpan="5" className="px-4 py-10 text-center text-slate-500">No leave records for this month.</td></tr> : visibleLeaves.map((leave) => (
                      <tr key={leave.id} className="align-top hover:bg-slate-50/70">
                        <td className="px-3 py-3"><p className="font-semibold text-slate-800">{leave.employeeName}</p><p className="text-sm text-slate-500">{leave.department}</p></td>
                        <td className="px-3 py-3 capitalize">{LEAVE_TYPES.find(([value]) => value === leave.leaveType)?.[1] || leave.leaveType}</td>
                        <td className="px-3 py-3 whitespace-nowrap">{formatDate(leave.startDate)}<br /><span className="text-sm text-slate-500">to {formatDate(leave.endDate)}</span></td>
                        <td className="px-3 py-3 whitespace-nowrap text-sm">{leave.payType === "without_pay" ? "Without pay" : "With pay"}</td>
                        <td className="px-3 py-3"><span className={`inline-flex rounded-full px-2.5 py-1 text-sm font-semibold capitalize ${leave.status === "approved" ? "bg-emerald-50 text-emerald-700" : leave.status === "pending" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}`}>{leave.status}</span>{leave.reason && <p className="mt-1 max-w-48 text-sm text-slate-500">{leave.reason}</p>}</td>
                        <td className="px-3 py-3"><div className="flex items-center gap-1">
                          {leave.status !== "approved" && <button onClick={() => updateStatus(leave, "approved")} title="Approve leave" className="rounded-lg p-2 text-emerald-700 hover:bg-emerald-50"><Check className="h-4 w-4" /></button>}
                          {leave.status !== "rejected" && <button onClick={() => updateStatus(leave, "rejected")} title="Reject leave" className="rounded-lg p-2 text-amber-700 hover:bg-amber-50"><X className="h-4 w-4" /></button>}
                          <button onClick={() => deleteLeave(leave)} title="Delete leave record" className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>
                        </div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="space-y-2">
                {loading ? <div className="py-8 text-center text-sm text-slate-500"><LoaderCircle className="mr-2 inline h-4 w-4 animate-spin" />Loading leave records...</div> : visibleLeaves.length === 0 ? <div className="py-8 text-center text-sm text-slate-500">No leave records for this month.</div> : visibleLeaves.map((leave) => (
                  <article key={leave.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2.5">
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-800">{leave.employeeName} · {leave.department || "Unassigned"}</p><p className="mt-0.5 text-sm text-slate-500">{LEAVE_TYPES.find(([value]) => value === leave.leaveType)?.[1] || leave.leaveType} · {formatDate(leave.startDate)} to {formatDate(leave.endDate)} · {leave.payType === "without_pay" ? "Without pay" : "With pay"}</p>{leave.reason && <p className="mt-1 truncate text-sm text-slate-500">{leave.reason}</p>}</div>
                    <span className={`rounded-full px-2.5 py-1 text-sm font-semibold capitalize ${leave.status === "approved" ? "bg-teal-100 text-teal-800" : leave.status === "pending" ? "bg-amber-100 text-amber-800" : "bg-rose-100 text-rose-800"}`}>{leave.status}</span>
                    <div className="flex items-center gap-0.5">
                      {leave.status !== "approved" && <button onClick={() => updateStatus(leave, "approved")} title="Approve leave" className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-50"><Check className="h-4 w-4" /></button>}
                      {leave.status !== "rejected" && <button onClick={() => updateStatus(leave, "rejected")} title="Reject leave" className="rounded-lg p-1.5 text-amber-700 hover:bg-amber-50"><X className="h-4 w-4" /></button>}
                      <button onClick={() => deleteLeave(leave)} title="Delete leave record" className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </article>
                ))}
              </div>
            </section>
            </div>

            <form onSubmit={submitLeave} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
              <div className="mb-4"><h2 className="text-sm font-bold">Add leave record</h2><p className="text-sm text-slate-500">Approved records count as scheduled leave.</p></div>
              <label className="mb-3 block text-sm font-medium">Employee<select required value={form.userId} onChange={(event) => setForm({ ...form, userId: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5"><option value="">Select employee</option>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.completeName || employee.CompleteName || employee.name || employee.email}</option>)}</select></label>
              <label className="mb-3 block text-sm font-medium">Leave type<select value={form.leaveType} onChange={(event) => setForm({ ...form, leaveType: event.target.value, ...(["cto", "wellness"].includes(event.target.value) ? { payType: "with_pay" } : {}) })} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5">{LEAVE_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              {form.leaveType === "cto" ? (
                <div className="mb-3 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2.5 text-sm text-teal-900" role="status">
                  <p className="font-medium">With full pay, from the COC balance</p>
                  <p className="mt-0.5">
                    {!cocBalance || cocBalance.loading ? "Checking COC balance…"
                      : cocBalance.error ? cocBalance.error
                      : !cocBalance.covered ? "This employee is not covered (job order / contract of service workers do not earn COC)."
                      : `Balance: ${formatHours(cocBalance.balance)} (a whole day uses ${formatHours(cocBalance.hoursPerDay)}, a half day ${formatHours(cocBalance.hoursPerDay / 2)})${cocBalance.expiring > 0 ? ` · ${formatHours(cocBalance.expiring)} lapse on Dec 31` : ""}.`}
                  </p>
                  <p className="mt-0.5 text-xs">Half or whole days only, at most 5 consecutive workdays. <Link to="/service-credits" className="underline">Service Credits</Link></p>
                </div>
              ) : form.leaveType === "wellness" ? (
                <div className="mb-3 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-sm text-violet-900" role="status">
                  <p className="font-medium">With full pay, separate from vacation and sick leave</p>
                  <p className="mt-0.5">
                    {!form.userId ? "Select an employee to see their wellness leave."
                      : !wellness || wellness.loading ? "Checking wellness leave…"
                      : wellness.error ? wellness.error
                      : !wellness.covered ? "This employee is not covered: job order and contract of service workers get wellness leave only if their contract says so."
                      : `${formatDays(wellness.remaining)} of ${wellness.entitlement} left for ${wellness.year}${wellness.pending > 0 ? ` (${formatDays(wellness.pending)} pending)` : ""} · valid until Dec 31, ${wellness.year}.`}
                  </p>
                  <p className="mt-0.5 text-xs">CSC MC No. 01, s. 2026: up to 3 consecutive days at a time, filed at least 5 days ahead (emergencies: on return). Unused days lapse at year-end and cannot be converted to cash. Keep mental health details out of the note.</p>
                </div>
              ) : (
                <>
                  <label className="mb-3 block text-sm font-medium">Pay classification<select value={form.payType} onChange={(event) => setForm({ ...form, payType: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5"><option value="with_pay">With pay (uses service credits)</option><option value="without_pay">Leave without pay</option></select></label>
                  {usesCredits && (
                    <div className="mb-3 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2.5 text-sm text-teal-900" role="status">
                      <p className="font-medium">Paid from service credits</p>
                      <p className="mt-0.5">
                        {!form.userId ? "Select an employee to see their service credits."
                          : !cocBalance || cocBalance.loading ? "Checking service credits…"
                          : cocBalance.error ? cocBalance.error
                          : !cocBalance.covered ? "Job order and contract of service workers have no service credits; file this as leave without pay."
                          : `Balance: ${formatDays(cocBalance.balance / cocBalance.hoursPerDay)} (${formatHours(cocBalance.balance)})${cocBalance.expiring > 0 ? ` · ${formatHours(cocBalance.expiring)} lapse on Dec 31` : ""}.`}
                      </p>
                      <p className="mt-0.5 text-xs">Approved and pending leave with pay is deducted from the balance, earliest-expiring credits first. <Link to="/service-credits" className="underline">Service Credits</Link></p>
                    </div>
                  )}
                </>
              )}
              <div className="mb-3 grid grid-cols-2 gap-3"><label className="text-sm font-medium">Start day portion<select value={form.startDayFraction} onChange={(event) => setForm({ ...form, startDayFraction: Number(event.target.value) })} className="mt-1 w-full rounded-xl border border-slate-200 px-2 py-2.5"><option value={1}>Full day</option><option value={0.5}>Half day</option></select></label><label className="text-sm font-medium">End day portion<select value={form.endDayFraction} onChange={(event) => setForm({ ...form, endDayFraction: Number(event.target.value) })} className="mt-1 w-full rounded-xl border border-slate-200 px-2 py-2.5"><option value={1}>Full day</option><option value={0.5}>Half day</option></select></label></div>
              <div className="mb-3 grid grid-cols-2 gap-3"><label className="text-sm font-medium">Start date<input required type="date" value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value })} className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 px-2 py-2.5" /></label><label className="text-sm font-medium">End date<input required type="date" min={form.startDate || undefined} value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })} className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 px-2 py-2.5" /></label></div>
              {usesCredits && creditCheck && !creditCheck.loading && (creditCheck.error || creditCheck.charged) && (
                <div className={`mb-3 rounded-xl border px-3 py-2.5 text-sm ${creditCheck.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900"}`} role={creditCheck.ok ? "status" : "alert"}>
                  {creditCheck.error ? <p>{creditCheck.error}</p>
                    : creditCheck.ok ? <p>Covered: these dates use {formatDays(creditCheck.neededDays)} ({formatHours(creditCheck.neededHours)}) of service credits.</p>
                    : <p>{creditCheck.message}</p>}
                  {switchToWithoutPay && (
                    <button type="button" onClick={() => setForm({ ...form, payType: "without_pay" })} className="mt-2 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-sm font-semibold text-rose-800 hover:bg-rose-100">Change to leave without pay</button>
                  )}
                </div>
              )}
              <label className="mb-3 block text-sm font-medium">Status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5"><option value="approved">Approved</option><option value="pending">Pending review</option><option value="rejected">Rejected</option></select></label>
              <label className="mb-4 block text-sm font-medium">Note (optional)<textarea rows="3" value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} className="mt-1 w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5" placeholder={form.leaveType === "wellness" ? "Optional; the reason is confidential" : "Add a short note"} /></label>
              <button disabled={saving || employees.length === 0 || creditsBlocked || Boolean(creditCheck?.loading)} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60">{saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}{saving ? "Saving…" : "Save leave record"}</button>
              <p className="mt-3 flex gap-2 text-sm leading-5 text-slate-500"><Clock3 className="mt-0.5 h-4 w-4 shrink-0" />Only approved leave dates are excluded from absence forecasting.</p>
            </form>
          </div>
        </main>
      </div>
      </div>
    </div>
  );
}
