import { Eye } from "lucide-react";
import { formatDuration } from "../utils/officialTime";

const STATUS_TONE = {
  present: "bg-emerald-100 text-emerald-800",
  late: "bg-amber-100 text-amber-800",
  undertime: "bg-orange-100 text-orange-800",
  absent: "bg-red-100 text-red-700",
  leave: "bg-blue-100 text-blue-800",
  rest: "bg-slate-100 text-slate-600",
  other: "bg-slate-100 text-slate-700"
};

/**
 * Daily time record of one month: one row per day,
 *   Date | Day | AM in/out | Afternoon in/out | PM in/out | Undertime | Remarks
 * Rows: { key, dayNumber, dayName, punches: [{in,out}×3], undertimeMinutes,
 * status, tone, remarks, future, restDay, record, leave }.
 */
export default function DailyTimeRecordTable({ rows, isDarkMode, onView }) {
  const border = isDarkMode ? "border-slate-700" : "border-slate-200";
  const muted = isDarkMode ? "text-slate-500" : "text-slate-400";
  const head = "bg-blue-900 text-white";
  const totalUndertime = rows.reduce((sum, row) => sum + (row.undertimeMinutes || 0), 0);
  const cell = `border-l px-2 py-2 text-center tabular-nums whitespace-nowrap ${border}`;

  return (
    <div className={`mt-3 overflow-x-auto rounded-xl border ${border}`}>
      <table className="w-full min-w-[840px] border-collapse text-sm">
        <thead className={`text-xs uppercase ${head}`}>
          <tr>
            <th scope="col" rowSpan={2} className="px-3 py-2 text-left">Date</th>
            <th scope="col" rowSpan={2} className="px-3 py-2 text-left">Day</th>
            {["AM", "Afternoon", "PM"].map((label) => (
              <th key={label} scope="colgroup" colSpan={2} className="border-l border-blue-800 px-2 pt-2 pb-1 text-center">{label}</th>
            ))}
            <th scope="col" rowSpan={2} className="border-l border-blue-800 px-3 py-2 text-center">Undertime</th>
            <th scope="col" rowSpan={2} className="border-l border-blue-800 px-3 py-2 text-left">Remarks</th>
            <th scope="col" rowSpan={2} className="px-2 py-2"><span className="sr-only">Details</span></th>
          </tr>
          <tr className="text-[11px] font-medium normal-case text-blue-100">
            {["AM", "Afternoon", "PM"].flatMap((label) => [
              <th key={`${label}-in`} scope="col" className="border-l border-blue-800 px-2 pb-2 text-center">In</th>,
              <th key={`${label}-out`} scope="col" className="px-2 pb-2 text-center">Out</th>
            ])}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const rowTone = row.future
              ? isDarkMode ? "text-slate-500" : "text-slate-400"
              : row.restDay
                ? isDarkMode ? "bg-slate-800/60 text-slate-300" : "bg-slate-50 text-slate-600"
                : isDarkMode ? "text-slate-200" : "text-slate-700";
            return (
              <tr key={row.key} className={`border-t ${border} ${rowTone}`}>
                <td className="px-3 py-2 font-semibold tabular-nums">{row.dayNumber}</td>
                <td className="px-3 py-2 whitespace-nowrap">{row.dayName}</td>
                {row.punches.flatMap((punch, index) => [
                  <td key={`${index}-in`} className={cell}>{punch.in || <span className={muted}>—</span>}</td>,
                  <td key={`${index}-out`} className="px-2 py-2 text-center tabular-nums whitespace-nowrap">{punch.out || <span className={muted}>—</span>}</td>
                ])}
                <td className={`${cell} font-medium ${row.undertimeMinutes ? (isDarkMode ? "text-orange-300" : "text-orange-700") : ""}`}>
                  {row.undertimeMinutes ? formatDuration(row.undertimeMinutes) : <span className={muted}>—</span>}
                </td>
                <td className={`border-l px-3 py-2 ${border}`}>
                  {row.status && (
                    <span className={`mr-2 inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_TONE[row.tone] || STATUS_TONE.other}`}>{row.status}</span>
                  )}
                  {row.remarks && <span className={`text-xs ${isDarkMode ? "text-slate-400" : "text-slate-500"}`}>{row.remarks}</span>}
                </td>
                <td className="px-2 py-2 text-right">
                  {(row.record || row.leave) && (
                    <button
                      type="button"
                      onClick={() => onView(row)}
                      className={`rounded-lg px-2 py-1 text-xs ${isDarkMode ? "bg-slate-800 text-blue-300 hover:bg-slate-700" : "bg-blue-50 text-blue-700 hover:bg-blue-100"}`}
                      aria-label={`Details for ${row.dayName} ${row.dayNumber}`}
                    >
                      <Eye className="inline h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
          {!rows.length && (
            <tr><td colSpan={11} className="p-6 text-center text-slate-500">No days match the search.</td></tr>
          )}
        </tbody>
        {rows.length > 0 && (
          <tfoot>
            <tr className={`border-t-2 font-semibold ${border} ${isDarkMode ? "bg-slate-800 text-slate-100" : "bg-blue-50 text-slate-800"}`}>
              <td colSpan={8} className="px-3 py-2 text-right">Total undertime</td>
              <td className={`${cell} ${totalUndertime ? (isDarkMode ? "text-orange-300" : "text-orange-700") : ""}`}>{totalUndertime ? formatDuration(totalUndertime) : "0m"}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
