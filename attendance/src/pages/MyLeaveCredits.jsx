import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CalendarHeart, CheckCircle2, Hourglass, Loader, Wallet } from "lucide-react";
import AppShell from "../components/AppShell";
import WellnessApplyForm from "../components/WellnessApplyForm";
import { cancelMyLeave, fetchMyLeaves, fetchMyServiceCredits, formatDate, formatDateRange, formatDays, formatHours } from "../utils/serviceCredits";

const LEAVE_LABELS = {
  annual: "Vacation leave",
  sick: "Sick leave",
  emergency: "Emergency leave",
  maternity: "Maternity leave",
  paternity: "Paternity leave",
  cto: "Compensatory time-off (CTO)",
  wellness: "Wellness leave",
  other: "Other"
};
const STATUS_STYLES = {
  approved: ["Approved", "bg-emerald-100 text-emerald-800", "bg-emerald-500/15 text-emerald-200"],
  pending: ["Pending", "bg-amber-100 text-amber-800", "bg-amber-500/15 text-amber-200"],
  rejected: ["Rejected", "bg-slate-200 text-slate-700", "bg-slate-500/20 text-slate-300"]
};
const rangeLabel = (start, end) => formatDateRange(start, end);

/**
 * Employee self-service: the signed-in employee's wellness leave (CSC MC
 * No. 01, s. 2026), service credits available as CTO, and leave this year.
 * Employees apply for wellness leave here (pending until HR approves it) and
 * can withdraw a pending application; HR records other leave.
 */
export default function MyLeaveCredits() {
  const API = import.meta.env.VITE_API_URL;
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem("theme");
    if (saved) return saved === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [leaves, setLeaves] = useState(null);
  const [credits, setCredits] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [withdrawing, setWithdrawing] = useState(null);

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  const load = useCallback(() => Promise.all([fetchMyLeaves(API), fetchMyServiceCredits(API)])
    .then(([leaveData, creditData]) => {
      setLeaves(leaveData);
      setCredits(creditData);
    })
    .catch((err) => setError(err.message || "Failed to load your leave credits.")), [API]);

  useEffect(() => {
    load();
  }, [load]);

  const withdraw = async (leave) => {
    if (!window.confirm(`Withdraw your ${(LEAVE_LABELS[leave.leaveType] || "leave").toLowerCase()} application for ${rangeLabel(String(leave.startDate).slice(0, 10), String(leave.endDate).slice(0, 10))}?`)) return;
    setError("");
    setNotice("");
    setWithdrawing(leave.id);
    try {
      const data = await cancelMyLeave(API, leave.id);
      setNotice(data.message);
      await load();
    } catch (err) {
      setError(err.message || "Unable to withdraw the leave.");
    } finally {
      setWithdrawing(null);
    }
  };
  const withdrawable = new Map((leaves?.leaves || []).filter((leave) => leave.selfFiled && leave.status === "pending").map((leave) => [leave.id, leave]));
  const withdrawButton = (id) => withdrawable.has(id) && (
    <button type="button" disabled={withdrawing === id} onClick={() => withdraw(withdrawable.get(id))} className={`rounded-lg border px-2 py-0.5 text-xs font-medium disabled:opacity-60 ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}>
      {withdrawing === id ? "Withdrawing…" : "Withdraw"}
    </button>
  );

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const body = isDarkMode ? "text-slate-300" : "text-slate-700";
  const rule = isDarkMode ? "border-slate-700" : "border-slate-200";
  const divide = isDarkMode ? "divide-slate-700" : "divide-slate-200";
  const card = `rounded-xl border ${isDarkMode ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-white"}`;
  const badge = (status) => {
    const [label, light, dark] = STATUS_STYLES[status] || STATUS_STYLES.pending;
    return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${isDarkMode ? dark : light}`}>{label}</span>;
  };

  const wellness = leaves?.wellness;
  const summary = credits?.summary;
  const creditsCovered = credits?.employee?.covered;
  const hoursPerDay = credits?.officialTime?.hoursPerDay || 8;

  return (
    <AppShell
      isDarkMode={isDarkMode}
      onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      title="My Leave Credits"
      subtitle="Your wellness leave, service credits and leave this year. Apply for wellness leave here; ask HR to file other leave."
      icon={Wallet}
    >
      <div className="space-y-5 p-5 md:p-6">
        {error && (
          <div role="alert" className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`}>
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            {notice}
          </div>
        )}
        {!leaves && !error && (
          <p className={`py-10 text-center text-sm ${muted}`}><Loader className="mr-2 inline h-4 w-4 animate-spin" />Loading…</p>
        )}

        {leaves && (
          <div className="grid gap-5 lg:grid-cols-2">
            <section className={card} aria-labelledby="wellness-heading">
              <div className={`flex items-start gap-3 border-b p-5 ${rule}`}>
                <div className={`rounded-xl p-2.5 ${isDarkMode ? "bg-violet-500/15 text-violet-300" : "bg-violet-50 text-violet-700"}`}><CalendarHeart className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1">
                  <h2 id="wellness-heading" className={`font-semibold ${strong}`}>Wellness leave {wellness.year}</h2>
                  <p className={`text-xs ${muted}`}>CSC MC No. 01, s. 2026 · with full pay, separate from vacation and sick leave</p>
                </div>
              </div>
              {!wellness.covered ? (
                <p className={`p-5 text-sm ${body}`}>Job order and contract of service workers get wellness leave only if their contract says so. Ask HR if yours does.</p>
              ) : (
                <div className="p-5">
                  <p className={`text-3xl font-bold tabular-nums ${strong}`}>
                    {formatDays(wellness.remaining)} <span className={`text-base font-normal ${muted}`}>of {wellness.entitlement} left</span>
                  </p>
                  <p className={`mt-1 text-sm ${muted}`}>
                    {formatDays(wellness.used)} used{wellness.pending > 0 ? ` · ${formatDays(wellness.pending)} pending` : ""} · valid until {formatDate(wellness.validUntil)}
                  </p>
                  <ul className={`mt-3 list-disc space-y-0.5 pl-5 text-sm ${body}`}>
                    <li>For mental health care, physical wellness or a break from work. The reason stays confidential.</li>
                    <li>At most {leaves.rules.maxConsecutiveDays} days per application, or separate days.</li>
                    <li>Apply at least {leaves.rules.filingLeadDays} days before the leave. For an emergency, ask HR to record it when you return.</li>
                    <li>Unused days lapse on Dec 31 and cannot be converted to cash.</li>
                  </ul>
                  {wellness.leaves.length > 0 && (
                    <ul className={`mt-4 divide-y rounded-lg border text-sm ${rule} ${divide}`}>
                      {wellness.leaves.map((leave) => (
                        <li key={leave.id} className="flex items-center justify-between gap-2 px-3 py-2">
                          <span className={body}>{rangeLabel(leave.startDate, leave.endDate)} · {formatDays(leave.days)}</span>
                          <span className="flex items-center gap-2">{withdrawButton(leave.id)}{badge(leave.status)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {wellness.remaining > 0 ? (
                    <WellnessApplyForm
                      API={API}
                      rules={leaves.rules}
                      remaining={wellness.remaining}
                      isDarkMode={isDarkMode}
                      onApplied={(message) => { setError(""); setNotice(message); load(); }}
                    />
                  ) : (
                    <p className={`mt-4 text-sm ${muted}`}>No wellness leave left to apply for in {wellness.year}.</p>
                  )}
                </div>
              )}
            </section>

            <section className={card} aria-labelledby="credits-heading">
              <div className={`flex items-start gap-3 border-b p-5 ${rule}`}>
                <div className={`rounded-xl p-2.5 ${isDarkMode ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-700"}`}><Hourglass className="h-5 w-5" /></div>
                <div className="min-w-0 flex-1">
                  <h2 id="credits-heading" className={`font-semibold ${strong}`}>Service credits</h2>
                  <p className={`text-xs ${muted}`}>Pays for CTO and for leave filed with pay</p>
                </div>
              </div>
              {!creditsCovered ? (
                <p className={`p-5 text-sm ${body}`}>Job order and contract of service workers do not earn service credits.</p>
              ) : (
                <div className="p-5">
                  <p className={`text-3xl font-bold tabular-nums ${strong}`}>
                    {formatDays(summary.balanceDays)} <span className={`text-base font-normal ${muted}`}>available ({formatHours(summary.balance)})</span>
                  </p>
                  <p className={`mt-1 text-sm ${muted}`}>
                    {formatHours(summary.used)} used (CTO and leave with pay) · 1 day = {formatHours(hoursPerDay)}
                  </p>
                  {summary.expiringThisYear > 0 && (
                    <p className={`mt-2 text-sm ${isDarkMode ? "text-amber-300" : "text-amber-700"}`}>
                      {formatHours(summary.expiringThisYear)} will lapse on {formatDate(`${credits.asOf.slice(0, 4)}-12-31`)} if not used.
                    </p>
                  )}
                  {credits.lots.length === 0 ? (
                    <p className={`mt-4 text-sm ${muted}`}>No service credits yet.</p>
                  ) : (
                    <ul className={`mt-4 divide-y rounded-lg border text-sm ${rule} ${divide}`}>
                      {[...credits.lots].reverse().map((lot) => (
                        <li key={lot.id} className="flex items-start justify-between gap-3 px-3 py-2">
                          <span className="min-w-0">
                            <span className={`font-medium ${strong}`}>{rangeLabel(lot.workDate, lot.endDate)}</span>
                            <span className={`block text-xs ${muted}`}>{[lot.authority, lot.activity].filter(Boolean).join(" · ") || "—"}</span>
                          </span>
                          <span className="shrink-0 text-right tabular-nums">
                            <span className={strong}>{lot.days != null ? formatDays(lot.days) : formatHours(lot.granted)}</span>
                            <span className={`block text-xs ${muted}`}>{lot.lapsed ? "lapsed" : `${formatHours(lot.remaining)} left · until ${formatDate(lot.expiresOn)}`}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {leaves && (
          <section className={card} aria-labelledby="leave-heading">
            <h2 id="leave-heading" className={`border-b p-5 font-semibold ${rule} ${strong}`}>My leave in {leaves.year}</h2>
            {leaves.leaves.length === 0 ? (
              <p className={`p-5 text-sm ${muted}`}>No leave recorded this year.</p>
            ) : (
              <ul className={`divide-y text-sm ${divide}`}>
                {leaves.leaves.map((leave) => (
                  <li key={leave.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                    <span className="min-w-0">
                      <span className={`font-medium ${strong}`}>{LEAVE_LABELS[leave.leaveType] || leave.leaveType}</span>
                      <span className={muted}> · {rangeLabel(String(leave.startDate).slice(0, 10), String(leave.endDate).slice(0, 10))} · {leave.payType === "without_pay" ? "Without pay" : "With pay"}{leave.selfFiled ? " · applied by you" : ""}</span>
                    </span>
                    <span className="flex items-center gap-2">{withdrawButton(leave.id)}{badge(leave.status)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    </AppShell>
  );
}
