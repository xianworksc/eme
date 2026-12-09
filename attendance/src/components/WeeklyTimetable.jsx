import {
  DAY_NAMES,
  PERIODS,
  PERIOD_LABELS,
  WEEK_ORDER,
  formatClock12,
  formatHours,
  minutesOfDay
} from "../utils/officialTime";

/**
 * Weekly table of official hours: Day | Morning | Afternoon | Evening, with
 * a time in and a time out for each period.
 *
 * - `days`: 7 entries (index 0 = Sunday) of { morning, afternoon, evening },
 *   each { in, out } or null
 * - `onChange(day, period, field, value)`: makes the table editable; field is
 *   "in" or "out". Without it the table is read-only.
 */
export default function WeeklyTimetable({ days, onChange, isDarkMode, disabled = false, caption }) {
  const editable = typeof onChange === "function";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const border = isDarkMode ? "border-slate-700" : "border-slate-200";
  const head = isDarkMode ? "bg-slate-900/70 text-slate-300" : "bg-slate-50 text-slate-600";
  const restRow = isDarkMode ? "bg-slate-900/40" : "bg-slate-50/70";
  const inputClass = `w-full min-w-[6rem] rounded-md border px-1.5 py-1 text-xs tabular-nums outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-60 ${
    isDarkMode ? "border-slate-600 bg-slate-900 text-slate-100 [color-scheme:dark]" : "border-slate-300 bg-white text-slate-900"
  }`;

  return (
    <div className={`overflow-x-auto rounded-xl border ${border}`}>
      <table className="w-full border-collapse text-sm">
        {caption && <caption className={`px-3 pt-2.5 text-left text-xs ${muted}`}>{caption}</caption>}
        <thead className={head}>
          <tr>
            <th scope="col" rowSpan={editable ? 2 : 1} className={`border-b px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide ${border}`}>
              Day
            </th>
            {PERIODS.map((period) => (
              <th
                key={period}
                scope="colgroup"
                colSpan={editable ? 2 : 1}
                className={`border-b border-l px-2 py-2 text-center text-xs font-semibold uppercase tracking-wide ${border}`}
              >
                {PERIOD_LABELS[period]}
              </th>
            ))}
          </tr>
          {editable && (
            <tr>
              {PERIODS.map((period) => (
                ["In", "Out"].map((label) => (
                  <th key={`${period}-${label}`} scope="col" className={`border-b px-2 pb-1.5 text-center text-[11px] font-medium ${label === "In" ? "border-l" : ""} ${border}`}>
                    {label}
                  </th>
                ))
              ))}
            </tr>
          )}
        </thead>
        <tbody>
          {WEEK_ORDER.map((day) => {
            const entry = days?.[day];
            const minutes = minutesOfDay(entry);
            return (
              <tr key={day} className={`border-b last:border-b-0 ${border} ${minutes ? "" : restRow}`}>
                <th scope="row" className="whitespace-nowrap px-3 py-1.5 text-left align-middle">
                  <span className="block font-medium">{DAY_NAMES[day]}</span>
                  <span className={`block text-[11px] font-normal tabular-nums ${muted}`}>
                    {minutes ? `${formatHours(minutes)} hrs` : "Rest day"}
                  </span>
                </th>
                {PERIODS.map((period) => {
                  const session = entry?.[period];
                  if (!editable) {
                    return (
                      <td key={period} className={`whitespace-nowrap border-l px-2 py-1.5 text-center tabular-nums ${border}`}>
                        {session?.in && session?.out
                          ? `${formatClock12(session.in)} – ${formatClock12(session.out)}`
                          : <span className={muted}>—</span>}
                      </td>
                    );
                  }
                  return ["in", "out"].map((field) => {
                    const id = `ot-${day}-${period}-${field}`;
                    return (
                      <td key={`${period}-${field}`} className={`px-1.5 py-1.5 ${field === "in" ? `border-l ${border}` : ""}`}>
                        <label htmlFor={id} className="sr-only">
                          {`${DAY_NAMES[day]} ${PERIOD_LABELS[period].toLowerCase()} time ${field}`}
                        </label>
                        <input
                          id={id}
                          type="time"
                          className={inputClass}
                          value={session?.[field] || ""}
                          disabled={disabled}
                          onChange={(event) => onChange(day, period, field, event.target.value)}
                        />
                      </td>
                    );
                  });
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
