import { useEffect, useState } from "react";
import { CalendarPlus, Loader } from "lucide-react";
import { applyMyWellnessLeave, formatDate, formatDays } from "../utils/serviceCredits";

const EMPTY = { startDate: "", endDate: "", startDayFraction: 1, endDayFraction: 1, reason: "" };

/**
 * Employee portal: apply for wellness leave (CSC MC No. 01, s. 2026). The
 * application is pending until HR approves it. Applied for at least
 * `rules.filingLeadDays` days ahead and at most `rules.maxConsecutiveDays`
 * days at a time; the server checks the dates before they can be sent.
 */
export default function WellnessApplyForm({ API, rules, remaining, isDarkMode, onApplied }) {
  const [form, setForm] = useState(EMPTY);
  const [check, setCheck] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const { startDate, endDate, startDayFraction, endDayFraction } = form;
  useEffect(() => {
    if (!startDate) {
      setCheck(null);
      return undefined;
    }
    let cancelled = false;
    setCheck({ loading: true });
    const timer = setTimeout(() => {
      applyMyWellnessLeave(API, { startDate, endDate: endDate || startDate, startDayFraction, endDayFraction, dryRun: true })
        .then((data) => { if (!cancelled) setCheck(data); })
        .catch((err) => { if (!cancelled) setCheck({ ok: false, message: err.message }); });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [API, startDate, endDate, startDayFraction, endDayFraction]);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      const data = await applyMyWellnessLeave(API, { ...form, endDate: form.endDate || form.startDate });
      setForm(EMPTY);
      setCheck(null);
      onApplied?.(data.message);
    } catch (err) {
      setError(err.message || "Unable to apply for wellness leave.");
    } finally {
      setSaving(false);
    }
  };

  const label = `block text-sm font-medium ${isDarkMode ? "text-slate-200" : "text-slate-700"}`;
  const input = `mt-1 w-full min-w-0 rounded-lg border px-3 py-2 text-sm ${isDarkMode ? "border-slate-600 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-900"}`;
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const blocked = !check || check.loading || !check.ok;
  const sameDay = !form.endDate || form.endDate === form.startDate;

  return (
    <form onSubmit={submit} className={`mt-5 rounded-lg border p-4 ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-violet-200 bg-violet-50/50"}`} aria-labelledby="wellness-apply-heading">
      <h3 id="wellness-apply-heading" className={`flex items-center gap-2 text-sm font-semibold ${isDarkMode ? "text-white" : "text-slate-900"}`}>
        <CalendarPlus className="h-4 w-4" /> Apply for wellness leave
      </h3>
      <p className={`mt-1 text-xs ${muted}`}>
        Apply at least {rules.filingLeadDays} days before the leave (earliest start today: {formatDate(rules.earliestStart)}), for at most {rules.maxConsecutiveDays} days at a time. You have {formatDays(remaining)} left. HR approves it.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className={label}>Start date
          <input required type="date" min={rules.earliestStart} value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value, endDate: form.endDate && form.endDate < event.target.value ? "" : form.endDate })} className={input} />
        </label>
        <label className={label}>End date
          <input type="date" min={form.startDate || rules.earliestStart} value={form.endDate} onChange={(event) => setForm({ ...form, endDate: event.target.value })} className={input} />
        </label>
        <label className={label}>{sameDay ? "Day" : "First day"}
          <select value={form.startDayFraction} onChange={(event) => setForm({ ...form, startDayFraction: Number(event.target.value), ...(sameDay ? { endDayFraction: Number(event.target.value) } : {}) })} className={input}>
            <option value={1}>Whole day</option><option value={0.5}>Half day</option>
          </select>
        </label>
        <label className={label}>Last day
          <select disabled={sameDay} value={sameDay ? form.startDayFraction : form.endDayFraction} onChange={(event) => setForm({ ...form, endDayFraction: Number(event.target.value) })} className={`${input} disabled:opacity-60`}>
            <option value={1}>Whole day</option><option value={0.5}>Half day</option>
          </select>
        </label>
      </div>
      <label className={`${label} mt-3`}>Note to HR (optional)
        <textarea rows="2" maxLength={500} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} className={`${input} resize-y`} placeholder="Optional. You do not need to say why; keep health details private." />
      </label>
      {check && !check.loading && (
        <p role={check.ok ? "status" : "alert"} className={`mt-3 rounded-lg border px-3 py-2 text-sm ${check.ok ? (isDarkMode ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800") : (isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700")}`}>
          {check.ok ? `OK: ${formatDays(check.days)} of wellness leave.` : check.message}
        </p>
      )}
      {error && <p role="alert" className={`mt-3 text-sm ${isDarkMode ? "text-red-300" : "text-red-700"}`}>{error}</p>}
      <button type="submit" disabled={saving || blocked} className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-60">
        {saving || check?.loading ? <Loader className="h-4 w-4 animate-spin" /> : <CalendarPlus className="h-4 w-4" />}
        {saving ? "Sending…" : "Apply for wellness leave"}
      </button>
    </form>
  );
}
