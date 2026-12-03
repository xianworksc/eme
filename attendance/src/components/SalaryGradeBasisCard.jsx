const formatMoney = (value) => {
  const amount = Number(value || 0);
  return Number.isFinite(amount) ? amount.toLocaleString("en-PH", { style: "currency", currency: "PHP" }) : "₱0.00";
};

const CATEGORY_LABELS = { regular: "Regular", cos: "COS", job_order: "Job order" };

const money = (value) => Math.round(Number(value || 0) * 100) / 100;

/**
 * Pay basis for the salary computation form, driven by the Salary Grade +
 * Step HR/admin assigned to the employee:
 *  - regular: monthly SG rate; each unpaid day = monthly ÷ 22 (× day length)
 *  - COS: monthly SG rate prorated by the scheduled working days
 *  - job order: daily rate (SG does not apply)
 */
export default function SalaryGradeBasisCard({
  isDarkMode,
  editingRecord,
  category,
  employee,
  basis,
  assigned,
  rates,
  needsGrade,
  workingDays,
  dayEquivalent = 1,
  payPeriodStart,
  onUseCategory,
  onUseOvertimeRate
}) {
  const recordCategory = employee?.employeeCategory || basis?.employee?.employeeCategory || "";
  const categoryMismatch = !editingRecord && recordCategory && recordCategory !== category && CATEGORY_LABELS[recordCategory];

  const tone = {
    violet: isDarkMode ? "border-violet-500/30 bg-violet-500/10 text-violet-100" : "border-violet-200 bg-violet-50 text-violet-900",
    amber: isDarkMode ? "border-amber-500/30 bg-amber-500/10 text-amber-100" : "border-amber-200 bg-amber-50 text-amber-900",
    slate: isDarkMode ? "border-slate-600 bg-slate-800/60 text-slate-200" : "border-slate-200 bg-slate-50 text-slate-700"
  };
  const tile = isDarkMode ? "bg-slate-900/40" : "bg-white/80";
  const muted = isDarkMode ? "opacity-75" : "opacity-80";

  const mismatchNote = categoryMismatch ? (
    <p className={`mt-2 text-xs ${muted}`}>
      Employee record category: <strong>{CATEGORY_LABELS[recordCategory]}</strong>.{" "}
      <button type="button" onClick={() => onUseCategory?.(recordCategory)} className="underline font-medium">
        Use it
      </button>
    </p>
  ) : null;

  if (editingRecord) {
    const current = employee?.assignedSalary || null;
    const savedLabel = editingRecord.salaryGrade || "manual rate";
    const changed = current && category !== "job_order"
      && (current.label !== editingRecord.salaryGrade || Number(current.monthlySalary) !== Number(editingRecord.salaryGradeAmount));
    return (
      <div className={`rounded-lg border px-3 py-2 text-xs ${changed ? tone.amber : tone.slate}`}>
        <p>
          Saved payslip priced at <strong>{savedLabel}</strong>
          {category !== "job_order" && <> · {formatMoney(editingRecord.salaryGradeAmount)}/month</>}.
        </p>
        {changed && (
          <p className="mt-1">
            The employee is now assigned <strong>{current.label}</strong> ({formatMoney(current.monthlySalary)}/month).
            Create a new payslip to apply the current Salary Grade.
          </p>
        )}
      </div>
    );
  }

  if (category === "job_order") {
    return (
      <div className={`rounded-lg border px-3 py-2 text-xs ${tone.slate}`}>
        <p><strong>Job order:</strong> paid on the daily rate × days rendered. Salary Grade does not apply.</p>
        {mismatchNote}
      </div>
    );
  }

  if (assigned && rates) {
    const perDayDeduction = category === "cos"
      ? (workingDays > 0 ? money(rates.monthly / workingDays) : null)
      : money(rates.daily * (dayEquivalent || 1));
    const overtime = rates.overtime || {
      ordinary: money(rates.hourly * 1.25),
      restDay: money(rates.hourly * 1.5)
    };
    const pricedOn = basis?.date || payPeriodStart;

    return (
      <div className={`rounded-lg border p-3 text-xs space-y-2 ${tone.violet}`} data-testid="salary-grade-basis">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <p className="text-sm">
            <span className="font-semibold">{assigned.label}</span>
            <span className={muted}> · assigned by HR</span>
          </p>
          <p className={muted}>
            {assigned.trancheLabel}
            {Number(assigned.adoptionRate) < 100 ? ` · ${assigned.adoptionRate}% LGU rate` : ""}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <div className={`rounded-md px-2 py-1.5 ${tile}`}>
            <p className={muted}>Monthly</p>
            <p className="font-semibold">{formatMoney(rates.monthly)}</p>
          </div>
          <div className={`rounded-md px-2 py-1.5 ${tile}`}>
            <p className={muted}>Daily (÷22)</p>
            <p className="font-semibold">{formatMoney(rates.daily)}</p>
          </div>
          <div className={`rounded-md px-2 py-1.5 ${tile}`}>
            <p className={muted}>Hourly (÷8)</p>
            <p className="font-semibold">{formatMoney(rates.hourly)}</p>
          </div>
        </div>
        <p>
          {category === "cos"
            ? <>COS pay = monthly rate ÷ {workingDays > 0 ? workingDays : "working"} scheduled day(s) × payable days
              {perDayDeduction !== null && <> · <strong>{formatMoney(perDayDeduction)}</strong> per unpaid day</>}.</>
            : <>Each absence / leave without pay deducts <strong>{formatMoney(perDayDeduction)}</strong>
              {Number(dayEquivalent) !== 1 && ` (daily rate × ${Number(dayEquivalent).toFixed(2)} for the longer official day)`}.</>}
        </p>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>Overtime:</span>
          <button type="button" onClick={() => onUseOvertimeRate?.(overtime.ordinary)} className="underline font-medium">
            {formatMoney(overtime.ordinary)}/hr workday (×1.25)
          </button>
          <span className={muted}>·</span>
          <button type="button" onClick={() => onUseOvertimeRate?.(overtime.restDay)} className="underline font-medium">
            {formatMoney(overtime.restDay)}/hr rest day/holiday (×1.5)
          </button>
        </p>
        <p className={muted}>
          Priced from the salary schedule in effect on {pricedOn || "the pay period start"}; the grade and amount cannot be edited here.
        </p>
        {mismatchNote}
      </div>
    );
  }

  if (needsGrade) {
    const name = employee?.employeeName || basis?.employee?.employeeName || "This employee";
    return (
      <div className={`rounded-lg border px-3 py-2 text-xs ${tone.amber}`} data-testid="salary-grade-missing">
        <p>
          <strong>No Salary Grade assigned.</strong> {name} is {CATEGORY_LABELS[category] === "COS" ? "a COS" : "a regular"} employee,
          so pay should come from their SG and step. Ask HR/Admin to assign one on the Employees page, or enter the monthly rate manually.
        </p>
        {mismatchNote}
      </div>
    );
  }

  if (basis?.status === "not_found") {
    return (
      <div className={`rounded-lg border px-3 py-2 text-xs ${tone.slate}`}>
        No employee account uses this biometric ID, so no Salary Grade is on file. Enter the monthly rate manually.
      </div>
    );
  }

  return mismatchNote ? <div className={`rounded-lg border px-3 py-2 text-xs ${tone.slate}`}>{mismatchNote}</div> : null;
}
