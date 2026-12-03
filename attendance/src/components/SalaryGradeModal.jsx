import { useEffect, useMemo, useState } from "react";
import { AlertCircle, AlertTriangle, BadgeCheck, Loader2, X } from "lucide-react";
import {
  SALARY_GRADE_COUNT,
  formatEffectiveDate,
  formatGradeLabel,
  formatPeso,
  formatPesoCents,
  rateFromSchedule,
  saveEmployeeSalaryGrade,
  stepCountForGrade
} from "../utils/salaryGrades";

const CATEGORY_LABELS = {
  regular: "Regular",
  cos: "Contract of Service",
  job_order: "Job Order"
};

/**
 * Dialog for HR/admin to assign a Salary Grade + Step to one employee, with a
 * live preview of the monthly, daily (÷22) and annual salary.
 */
export default function SalaryGradeModal({ API, employee, schedule, isDarkMode, onClose, onSaved }) {
  const [grade, setGrade] = useState(employee?.salaryGrade ? String(employee.salaryGrade) : "");
  const [step, setStep] = useState(employee?.salaryStep ? Number(employee.salaryStep) : 1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  const stepCount = grade ? stepCountForGrade(grade) : 8;
  const effectiveStep = Math.min(step, stepCount);
  const monthly = grade ? rateFromSchedule(schedule, grade, effectiveStep) : null;
  const official = grade ? schedule?.grades?.[Number(grade) - 1]?.steps?.[effectiveStep - 1]?.officialRate : null;
  const adoptionRate = Number(schedule?.adoptionRate ?? 100);
  const isJobOrder = employee?.employeeCategory === "job_order";
  const unchanged = String(employee?.salaryGrade || "") === grade && Number(employee?.salaryStep || 0) === effectiveStep;

  const gradeOptions = useMemo(
    () =>
      Array.from({ length: SALARY_GRADE_COUNT }, (_, index) => {
        const value = index + 1;
        const steps = schedule?.grades?.[index]?.steps || [];
        const first = steps[0]?.monthlySalary;
        const last = steps[steps.length - 1]?.monthlySalary;
        return { value, label: `SG ${value}${first ? ` — ${formatPeso(first)} to ${formatPeso(last)}` : ""}` };
      }),
    [schedule]
  );

  const save = async (clear = false) => {
    setSaving(true);
    setError("");
    try {
      const result = await saveEmployeeSalaryGrade(API, employee.id, clear
        ? { salaryGrade: null, salaryStep: null }
        : { salaryGrade: Number(grade), salaryStep: effectiveStep });
      onSaved(result);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  const panel = isDarkMode ? "border-slate-700 bg-slate-800 text-slate-100" : "border-slate-200 bg-white text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const fieldClass = `w-full rounded-lg border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-500 ${isDarkMode ? "border-slate-600 bg-slate-900 text-slate-100" : "border-slate-300 bg-white text-slate-900"}`;
  const subtle = isDarkMode ? "border-slate-700 bg-slate-900/50" : "border-slate-200 bg-slate-50";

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
        aria-labelledby="salary-grade-title"
        onSubmit={(event) => {
          event.preventDefault();
          if (grade) save(false);
        }}
        className={`w-full max-w-xl max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border shadow-2xl ${panel}`}
      >
        <div className={`flex items-start justify-between gap-4 border-b px-5 py-4 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
          <div className="min-w-0">
            <h2 id="salary-grade-title" className="text-lg font-semibold">Set salary grade</h2>
            <p className={`truncate text-sm ${muted}`}>
              {employee.CompleteName}
              {employee.position ? ` · ${employee.position}` : ""}
              {employee.employeeCategory ? ` · ${CATEGORY_LABELS[employee.employeeCategory] || employee.employeeCategory}` : ""}
            </p>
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

        <div className="space-y-5 px-5 py-5">
          <div className={`rounded-lg border px-3 py-2 text-xs ${subtle} ${muted}`}>
            {schedule?.label} ({schedule?.legalBasis}), effective {formatEffectiveDate(schedule?.effectiveDate)}
            {adoptionRate < 100 ? ` · paid at ${adoptionRate}% of the schedule` : ""}
          </div>

          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Salary grade</span>
            <select
              className={fieldClass}
              value={grade}
              onChange={(event) => {
                setGrade(event.target.value);
                setStep((current) => Math.min(current, stepCountForGrade(event.target.value)));
              }}
              autoFocus
            >
              <option value="">Select a salary grade…</option>
              {gradeOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <fieldset disabled={!grade}>
            <legend className="mb-1.5 text-sm font-medium">Step</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Array.from({ length: 8 }, (_, index) => {
                const value = index + 1;
                const available = !grade || value <= stepCount;
                const selected = grade && value === effectiveStep;
                const amount = grade && available ? rateFromSchedule(schedule, grade, value) : null;
                return (
                  <button
                    key={value}
                    type="button"
                    disabled={!grade || !available}
                    onClick={() => setStep(value)}
                    aria-pressed={Boolean(selected)}
                    className={`rounded-lg border px-2 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                      selected
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : isDarkMode
                          ? "border-slate-600 bg-slate-900 hover:border-emerald-500"
                          : "border-slate-300 bg-white hover:border-emerald-400 hover:bg-emerald-50"
                    }`}
                  >
                    <span className="block text-xs font-semibold">Step {value}</span>
                    <span className={`block text-xs tabular-nums ${selected ? "text-white/85" : muted}`}>
                      {amount ? formatPeso(amount) : available ? "—" : "n/a"}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className={`grid grid-cols-3 gap-2 rounded-xl border p-3 sm:gap-3 sm:p-4 ${subtle}`}>
            <div>
              <p className={`text-xs ${muted}`}>Monthly</p>
              <p className="text-sm font-bold tabular-nums sm:text-lg">{monthly ? formatPeso(monthly) : "—"}</p>
              {monthly && adoptionRate < 100 && <p className={`text-[11px] ${muted}`}>{formatPeso(official)} at 100%</p>}
            </div>
            <div>
              <p className={`text-xs ${muted}`}>Daily (÷22)</p>
              <p className="text-sm font-bold tabular-nums sm:text-lg">{monthly ? formatPesoCents(Math.round((monthly / 22) * 100) / 100) : "—"}</p>
            </div>
            <div>
              <p className={`text-xs ${muted}`}>Annual</p>
              <p className="text-sm font-bold tabular-nums sm:text-lg">{monthly ? formatPeso(monthly * 12) : "—"}</p>
            </div>
          </div>

          {isJobOrder && (
            <div className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${isDarkMode ? "border-amber-500/30 bg-amber-500/10 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              Job order pay is computed from the daily rate in the salary profile, so this grade is kept for reference only.
            </div>
          )}

          {!employee.employeeBiometricId && (
            <div className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${isDarkMode ? "border-amber-500/30 bg-amber-500/10 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              This employee has no Employee ID yet. Payroll looks up the grade by Employee ID, so set one before running payroll.
            </div>
          )}

          {error && (
            <div className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`} role="alert">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              {error}
            </div>
          )}
        </div>

        <div className={`flex flex-wrap items-center justify-between gap-2 border-t px-5 py-4 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
          <div>
            {employee.salaryGrade && (
              <button
                type="button"
                onClick={() => save(true)}
                disabled={saving}
                className={`rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-60 ${isDarkMode ? "text-red-300 hover:bg-red-500/10" : "text-red-600 hover:bg-red-50"}`}
              >
                Remove grade
              </button>
            )}
          </div>
          <div className="flex gap-2">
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
              disabled={saving || !grade || unchanged}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />}
              {grade ? `Save ${formatGradeLabel(grade, effectiveStep)}` : "Save"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
