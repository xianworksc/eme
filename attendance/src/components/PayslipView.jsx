import { Printer } from "lucide-react";
import { formatDepartmentLabel } from "../utils/departments";
import { CATEGORY_LABELS, formatMoney, formatPeriod, payslipLines, printPayslip } from "../utils/payroll";

/**
 * A payslip document for one pay period. Used by employees (My Payslips)
 * and by payroll staff when checking saved payslips. Printable.
 */
export default function PayslipView({ payslip, employee, isDarkMode, showPrint = true }) {
  if (!payslip) return null;
  const { earnings, deductions } = payslipLines(payslip);
  const breakdown = payslip.deductionBreakdown || {};
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const rule = isDarkMode ? "border-slate-700" : "border-slate-200";
  const gross = Number(payslip.grossSalary || 0) + Number(payslip.overtimePay || 0);
  const employerShare = Number(payslip.employerContribution || 0);
  const name = employee?.CompleteName || payslip.employeeName;
  const office = formatDepartmentLabel(employee?.campus || payslip.campus);
  const isSemiMonthly = payslip.payFrequency === "semi_monthly";

  return (
    <article className={`payslip-document mx-auto w-full max-w-2xl rounded-xl border p-5 sm:p-6 ${isDarkMode ? "border-slate-700 bg-slate-900" : "border-slate-200 bg-white"}`}>
      <header className={`flex flex-wrap items-start justify-between gap-3 border-b pb-4 ${rule}`}>
        <div>
          <p className={`text-xs font-semibold uppercase tracking-wide ${muted}`}>Municipality of Bongabong · Payslip</p>
          <h2 className={`mt-1 text-lg font-bold ${strong}`}>{formatPeriod(payslip.payPeriodStart, payslip.payPeriodEnd)}</h2>
          <p className={`text-xs ${muted}`}>
            {isSemiMonthly ? "Semi-monthly payroll" : "Monthly payroll"}
            {payslip.releasedAt ? ` · Released ${new Date(payslip.releasedAt).toLocaleDateString()}` : ""}
          </p>
        </div>
        {showPrint && (
          <button
            type="button"
            onClick={printPayslip}
            className={`payslip-no-print inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-800" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}
          >
            <Printer className="h-4 w-4" />
            Print
          </button>
        )}
      </header>

      <dl className={`grid grid-cols-2 gap-x-4 gap-y-2 border-b py-4 text-sm sm:grid-cols-4 ${rule}`}>
        <div className="col-span-2">
          <dt className={`text-xs ${muted}`}>Employee</dt>
          <dd className={`font-semibold ${strong}`}>{name}</dd>
          {employee?.position && <dd className={`text-xs ${muted}`}>{employee.position}</dd>}
        </div>
        <div>
          <dt className={`text-xs ${muted}`}>Employee ID</dt>
          <dd className={strong}>{payslip.employeeBiometricId || "—"}</dd>
        </div>
        <div>
          <dt className={`text-xs ${muted}`}>Office</dt>
          <dd className={strong}>{office}</dd>
        </div>
        <div>
          <dt className={`text-xs ${muted}`}>Category</dt>
          <dd className={strong}>{CATEGORY_LABELS[payslip.employeeCategory] || payslip.employeeCategory}</dd>
        </div>
        <div>
          <dt className={`text-xs ${muted}`}>{payslip.employeeCategory === "job_order" ? "Daily rate" : "Monthly rate"}</dt>
          <dd className={strong}>
            {payslip.employeeCategory === "job_order" ? formatMoney(payslip.dailyRate) : formatMoney(payslip.salaryGradeAmount)}
            {payslip.salaryGrade ? <span className={`ml-1 text-xs ${muted}`}>({payslip.salaryGrade})</span> : null}
          </dd>
        </div>
        <div>
          <dt className={`text-xs ${muted}`}>Workdays</dt>
          <dd className={strong}>{Number(payslip.workingDays || 0)}</dd>
        </div>
        <div>
          <dt className={`text-xs ${muted}`}>Days absent / LWOP</dt>
          <dd className={strong}>{Number(payslip.absentDays || 0)}</dd>
        </div>
      </dl>

      <div className="grid gap-5 py-4 sm:grid-cols-2">
        <section>
          <h3 className={`mb-2 text-xs font-semibold uppercase tracking-wide ${muted}`}>Earnings</h3>
          <table className="w-full text-sm">
            <tbody>
              {earnings.map((line) => (
                <tr key={line.label}>
                  <td className={`py-1 ${strong}`}>{line.label}</td>
                  <td className={`py-1 text-right tabular-nums ${strong}`}>{formatMoney(line.amount)}</td>
                </tr>
              ))}
              <tr className={`border-t ${rule}`}>
                <td className={`pt-2 font-semibold ${strong}`}>Gross pay</td>
                <td className={`pt-2 text-right font-semibold tabular-nums ${strong}`}>{formatMoney(gross)}</td>
              </tr>
            </tbody>
          </table>
        </section>
        <section>
          <h3 className={`mb-2 text-xs font-semibold uppercase tracking-wide ${muted}`}>Deductions</h3>
          <table className="w-full text-sm">
            <tbody>
              {deductions.length === 0 && (
                <tr><td className={`py-1 ${muted}`} colSpan={2}>No deductions</td></tr>
              )}
              {deductions.map((line) => (
                <tr key={line.label}>
                  <td className={`py-1 ${strong}`}>{line.label}</td>
                  <td className={`py-1 text-right tabular-nums ${strong}`}>{formatMoney(line.amount)}</td>
                </tr>
              ))}
              <tr className={`border-t ${rule}`}>
                <td className={`pt-2 font-semibold ${strong}`}>Total deductions</td>
                <td className={`pt-2 text-right font-semibold tabular-nums ${strong}`}>{formatMoney(payslip.totalDeduction)}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>

      <div className={`flex items-center justify-between rounded-lg px-4 py-3 ${isDarkMode ? "bg-emerald-500/10" : "bg-emerald-50"}`}>
        <span className={`text-sm font-semibold ${isDarkMode ? "text-emerald-200" : "text-emerald-800"}`}>Net pay</span>
        <span className={`text-xl font-bold tabular-nums ${isDarkMode ? "text-emerald-200" : "text-emerald-800"}`}>{formatMoney(payslip.netSalary)}</span>
      </div>

      <footer className={`mt-4 space-y-1 text-xs ${muted}`}>
        {employerShare > 0 && <p>Government (employer) share remitted for you this period: {formatMoney(employerShare)}.</p>}
        {breakdown.splitFromMonthly && <p>Monthly contributions and tax are split evenly between the two pay periods of the month.</p>}
        {payslip.remarks && <p>Remarks: {payslip.remarks}</p>}
        <p>This is a system-generated payslip. Questions? Contact the HR or Accounting office.</p>
      </footer>
    </article>
  );
}
