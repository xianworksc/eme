import WeeklyTimetable from "./WeeklyTimetable";
import {
  ARRANGEMENT_HINTS,
  ARRANGEMENT_LABELS,
  DAY_LABELS,
  FALLBACK_PRESETS,
  describeTimes,
  formatClock12,
  formatDays,
  formatHours,
  editableDays,
  minutesOfDay,
  parseClock,
  requiredMinutesPerDay,
  uniformDays,
  workDaysOfTable
} from "../utils/officialTime";

const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

/**
 * Controlled editor for one official-time schedule: arrangement presets,
 * workdays, time in/out, break, flexitime window and grace period, plus a
 * live summary of daily and weekly hours, and the weekly table of morning,
 * afternoon and evening hours for each day.
 *
 * The fields above the table set the same hours for every workday and
 * rewrite the table; editing the table sets hours day by day
 * (`customDays`).
 */
export default function OfficialTimeEditor({ value, onChange, presets = FALLBACK_PRESETS, isDarkMode, disabled = false }) {
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const controlClass = `w-full rounded-lg border px-3 py-2 text-sm tabular-nums outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-60 ${isDarkMode ? "border-slate-600 bg-slate-900 text-slate-100 [color-scheme:dark]" : "border-slate-300 bg-white text-slate-900"}`;
  const subtle = isDarkMode ? "border-slate-700 bg-slate-900/50" : "border-slate-200 bg-slate-50";

  const set = (patch) => onChange({ ...value, ...patch });
  const tableOf = (schedule) => editableDays(uniformDays(schedule));
  // Adjusting hours keeps the arrangement (a 7:30–6:30 compressed week is
  // still a compressed week); changing the days of a preset makes it custom.
  // The same hours then apply to every workday in the weekly table.
  const edit = (patch) => {
    const next = { ...value, ...patch };
    onChange({ ...next, days: tableOf(next), customDays: false });
  };

  // One cell of the weekly table.
  const editCell = (day, period, field, text) => {
    const days = value.days.map((entry, index) => (index === day ? { ...entry, [period]: { ...entry[period], [field]: text } } : entry));
    set({ days, workDays: workDaysOfTable(days), customDays: true });
  };

  const applyPreset = (key) => {
    const preset = presets[key] || FALLBACK_PRESETS[key];
    if (!preset) {
      set({ arrangement: "custom" });
      return;
    }
    const next = {
      arrangement: key,
      workDays: [...preset.workDays],
      timeIn: preset.timeIn,
      timeOut: preset.timeOut,
      breakStart: preset.breakStart || "",
      breakEnd: preset.breakEnd || "",
      flexibleUntil: preset.flexibleUntil || "",
      graceMinutes: Number(value.graceMinutes ?? preset.graceMinutes ?? 0)
    };
    onChange({ ...next, days: tableOf(next), customDays: false });
  };

  const toggleDay = (day) => {
    const workDays = value.workDays.includes(day)
      ? value.workDays.filter((item) => item !== day)
      : [...value.workDays, day].sort((a, b) => a - b);
    // A day switched on gets the hours above; a day switched off is cleared.
    const days = value.days.map((entry, index) => (index === day ? tableOf({ ...value, workDays: workDays.includes(day) ? [day] : [] })[day] : entry));
    set({ workDays, days, arrangement: value.arrangement === "flexitime" ? "flexitime" : "custom" });
  };

  const dailyMinutes = requiredMinutesPerDay(value);
  const breakStartMinutes = parseClock(value.breakStart);
  const breakEndMinutes = parseClock(value.breakEnd);
  const breakMinutes = breakStartMinutes !== null && breakEndMinutes !== null ? Math.max(0, breakEndMinutes - breakStartMinutes) : 0;
  const isFlexi = value.arrangement === "flexitime";
  const byDay = value.customDays && !isFlexi;
  const dayMinutes = value.workDays.map((day) => minutesOfDay(value.days?.[day]));
  const weeklyMinutes = byDay ? dayMinutes.reduce((sum, minutes) => sum + minutes, 0) : dailyMinutes * value.workDays.length;
  const minDay = dayMinutes.length ? Math.min(...dayMinutes) : 0;
  const maxDay = dayMinutes.length ? Math.max(...dayMinutes) : 0;

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      <div>
        <legend className="mb-1.5 text-sm font-medium">Work arrangement</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup">
          {Object.keys(ARRANGEMENT_LABELS).map((key) => {
            const selected = value.arrangement === key;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => applyPreset(key)}
                className={`rounded-lg border px-3 py-2 text-left text-sm font-medium transition-colors ${
                  selected
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : isDarkMode
                      ? "border-slate-600 bg-slate-900 hover:border-emerald-500"
                      : "border-slate-300 bg-white hover:border-emerald-400 hover:bg-emerald-50"
                }`}
              >
                {ARRANGEMENT_LABELS[key]}
              </button>
            );
          })}
        </div>
        <p className={`mt-1.5 text-xs ${muted}`}>{ARRANGEMENT_HINTS[value.arrangement]}</p>
      </div>

      <div>
        <span className="mb-1.5 block text-sm font-medium">Workdays</span>
        <div className="flex flex-wrap gap-1.5">
          {DAY_ORDER.map((day) => {
            const selected = value.workDays.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleDay(day)}
                className={`h-9 min-w-[3rem] rounded-lg border px-2 text-sm font-medium transition-colors ${
                  selected
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : isDarkMode
                      ? "border-slate-600 bg-slate-900 text-slate-300 hover:border-emerald-500"
                      : "border-slate-300 bg-white text-slate-600 hover:border-emerald-400"
                }`}
              >
                {DAY_LABELS[day]}
              </button>
            );
          })}
        </div>
        <p className={`mt-1.5 text-xs ${muted}`}>Days that are not selected are rest days. They never count as absences.</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">{isFlexi ? "Earliest time in" : "Time in"}</span>
          <input type="time" className={controlClass} value={value.timeIn} onChange={(event) => edit({ timeIn: event.target.value })} required />
        </label>
        {isFlexi ? (
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Latest time in</span>
            <input type="time" className={controlClass} value={value.flexibleUntil || ""} onChange={(event) => set({ flexibleUntil: event.target.value })} required />
          </label>
        ) : (
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Time out</span>
            <input type="time" className={controlClass} value={value.timeOut} onChange={(event) => edit({ timeOut: event.target.value })} required />
          </label>
        )}
        {isFlexi && (
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">Time out when arriving at the earliest time</span>
            <input type="time" className={controlClass} value={value.timeOut} onChange={(event) => set({ timeOut: event.target.value })} required />
            <span className={`mt-1 block text-xs ${muted}`}>
              This sets the hours required each day. Someone arriving later must stay the same number of hours.
            </span>
          </label>
        )}
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Break start</span>
          <input type="time" className={controlClass} value={value.breakStart || ""} onChange={(event) => edit({ breakStart: event.target.value })} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Break end</span>
          <input type="time" className={controlClass} value={value.breakEnd || ""} onChange={(event) => edit({ breakEnd: event.target.value })} />
        </label>
        <label className="block text-sm sm:col-span-2">
          <span className="mb-1 block font-medium">Grace period</span>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min="0"
              max="60"
              className={`${controlClass} max-w-[6rem]`}
              value={value.graceMinutes}
              onChange={(event) => set({ graceMinutes: event.target.value })}
            />
            <span className={`text-sm ${muted}`}>minutes before an arrival counts as late</span>
          </div>
        </label>
      </div>

      <div className={`grid grid-cols-3 gap-2 rounded-xl border p-3 sm:gap-3 ${subtle}`} aria-live="polite">
        <div className="min-w-0">
          <p className={`text-xs ${muted}`}>Schedule</p>
          <p className="truncate text-sm font-semibold">{formatDays(value.workDays)}</p>
          <p className={`truncate text-xs ${muted}`}>{byDay ? "Hours vary by day" : describeTimes(value)}</p>
        </div>
        <div>
          <p className={`text-xs ${muted}`}>Per day</p>
          <p className="text-sm font-bold tabular-nums sm:text-lg">
            {byDay ? (minDay === maxDay ? formatHours(maxDay) : `${formatHours(minDay)}–${formatHours(maxDay)}`) : formatHours(dailyMinutes)} hrs
          </p>
          {!byDay && breakMinutes > 0 && (
            <p className={`text-xs ${muted}`}>+ {formatHours(breakMinutes)}h break from {formatClock12(value.breakStart)}</p>
          )}
        </div>
        <div>
          <p className={`text-xs ${muted}`}>Per week</p>
          <p className={`text-sm font-bold tabular-nums sm:text-lg ${weeklyMinutes !== 2400 ? (isDarkMode ? "text-amber-300" : "text-amber-700") : ""}`}>
            {formatHours(weeklyMinutes)} hrs
          </p>
          {weeklyMinutes !== 2400 && <p className={`text-xs ${muted}`}>CSC norm is 40</p>}
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex flex-wrap items-end justify-between gap-2">
          <div>
            <span className="block text-sm font-medium">Weekly schedule</span>
            <span className={`block text-xs ${muted}`}>
              {isFlexi
                ? "Flexitime uses the same arrival window every day. The table shows the hours when arriving at the earliest time."
                : "Set the morning, afternoon and evening hours of each day. Leave a day empty for a rest day."}
            </span>
          </div>
          {byDay && (
            <button
              type="button"
              onClick={() => edit({})}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${isDarkMode ? "border-slate-600 hover:bg-slate-700" : "border-slate-300 hover:bg-slate-100"}`}
            >
              Use the same hours every day
            </button>
          )}
        </div>
        <WeeklyTimetable
          days={isFlexi ? tableOf(value) : value.days}
          onChange={isFlexi ? undefined : editCell}
          isDarkMode={isDarkMode}
          disabled={disabled}
        />
        {byDay && (
          <p className={`mt-1.5 text-xs ${isDarkMode ? "text-amber-300" : "text-amber-700"}`}>
            The hours differ by day, so this table is saved. Changing the times above sets the same hours for every workday again.
          </p>
        )}
      </div>
    </fieldset>
  );
}
