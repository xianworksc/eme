import { useEffect, useState } from "react";
import { AlertCircle, CalendarClock, Loader2, X } from "lucide-react";
import OfficialTimeEditor from "./OfficialTimeEditor";
import WeeklyTimetable from "./WeeklyTimetable";
import {
  FALLBACK_PRESETS,
  describeOfficialTime,
  toEditableSchedule,
  toSchedulePayload,
  validateSchedule,
  weeklyTimetable
} from "../utils/officialTime";

/**
 * Dialog for editing one official time: an employee's, a department's, or
 * the system default.
 *
 * - `current`: the schedule in effect now (API payload)
 * - `inherited`: the schedule this level would fall back to, with
 *   `inheritLabel` (e.g. "Follow the HRMO schedule"); omit for the default
 * - `hasOverride`: whether this level currently has its own schedule
 * - `onSave(scheduleOrNull)`: resolves after saving; null means inherit
 */
export default function OfficialTimeModal({
  title,
  subtitle,
  current,
  inherited,
  inheritLabel,
  hasOverride = true,
  presets = FALLBACK_PRESETS,
  isDarkMode,
  onClose,
  onSave,
  footnote
}) {
  const canInherit = Boolean(inherited);
  const [mode, setMode] = useState(canInherit && !hasOverride ? "inherit" : "custom");
  const [draft, setDraft] = useState(() => toEditableSchedule(current || presets.standard));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  const validation = mode === "custom" ? validateSchedule(draft) : "";

  const submit = async (event) => {
    event.preventDefault();
    if (validation) {
      setError(validation);
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(mode === "inherit" ? null : toSchedulePayload(draft));
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  const panel = isDarkMode ? "border-slate-700 bg-slate-800 text-slate-100" : "border-slate-200 bg-white text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const divider = isDarkMode ? "border-slate-700" : "border-slate-200";
  const optionClass = (active) => `flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-sm transition-colors ${
    active
      ? isDarkMode ? "border-emerald-500 bg-emerald-500/10" : "border-emerald-500 bg-emerald-50"
      : isDarkMode ? "border-slate-700 hover:border-slate-500" : "border-slate-200 hover:border-slate-300"
  }`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="official-time-title"
        onSubmit={submit}
        noValidate
        className={`flex max-h-[calc(100vh-2rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border shadow-2xl ${panel}`}
      >
        <div className={`flex items-start justify-between gap-4 border-b px-5 py-4 ${divider}`}>
          <div className="min-w-0">
            <h2 id="official-time-title" className="text-lg font-semibold">{title}</h2>
            {subtitle && <p className={`truncate text-sm ${muted}`}>{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className={`rounded-lg border p-1.5 ${isDarkMode ? "border-slate-600 text-slate-300 hover:bg-slate-700" : "border-slate-300 text-slate-600 hover:bg-slate-100"}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 py-5">
          {canInherit && (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className={optionClass(mode === "inherit")}>
                <input type="radio" name="official-time-mode" className="mt-1 accent-emerald-600" checked={mode === "inherit"} onChange={() => setMode("inherit")} />
                <span className="min-w-0">
                  <span className="block font-medium">{inheritLabel}</span>
                  <span className={`block text-xs ${muted}`}>{describeOfficialTime(inherited)}</span>
                </span>
              </label>
              <label className={optionClass(mode === "custom")}>
                <input type="radio" name="official-time-mode" className="mt-1 accent-emerald-600" checked={mode === "custom"} onChange={() => setMode("custom")} />
                <span>
                  <span className="block font-medium">Set a specific official time</span>
                  <span className={`block text-xs ${muted}`}>Takes priority over the schedule on the left.</span>
                </span>
              </label>
            </div>
          )}

          {mode === "custom" ? (
            <OfficialTimeEditor value={draft} onChange={setDraft} presets={presets} isDarkMode={isDarkMode} disabled={saving} />
          ) : (
            <>
              <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-slate-700 bg-slate-900/50" : "border-slate-200 bg-slate-50"}`}>
                <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  Attendance and payroll will use <strong>{describeOfficialTime(inherited)}</strong>. If that schedule changes later, this one follows it.
                </span>
              </div>
              <div>
                <span className="mb-1.5 block text-sm font-medium">Weekly schedule</span>
                <WeeklyTimetable days={weeklyTimetable(inherited)} isDarkMode={isDarkMode} />
                <p className={`mt-1.5 text-xs ${muted}`}>To set different hours here, choose “Set a specific official time”.</p>
              </div>
            </>
          )}

          {footnote && <p className={`text-xs ${muted}`}>{footnote}</p>}

          {(error || (validation && mode === "custom")) && (
            <div className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`} role="alert">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {error || validation}
            </div>
          )}
        </div>

        <div className={`flex justify-end gap-2 border-t px-5 py-4 ${divider}`}>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className={`rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-60 ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || Boolean(validation)}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}
            Save official time
          </button>
        </div>
      </form>
    </div>
  );
}
