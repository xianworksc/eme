import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertCircle, FileText, Loader, Receipt } from "lucide-react";
import AppShell from "../components/AppShell";
import PayslipView from "../components/PayslipView";
import { fetchMyPayslip, fetchMyPayslips, formatMoney, formatPeriod } from "../utils/payroll";

/**
 * Employee self-service: payslips released to the signed-in employee by
 * HR/Accounting, newest first, viewable and printable.
 */
export default function MyPayslips() {
  const API = import.meta.env.VITE_API_URL;
  const [searchParams, setSearchParams] = useSearchParams();
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");
    if (savedTheme) return savedTheme === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [payslips, setPayslips] = useState(null);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState("");
  const selectedId = Number(searchParams.get("id")) || payslips?.[0]?.id || null;

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  useEffect(() => {
    fetchMyPayslips(API)
      .then((data) => setPayslips(data.payslips || []))
      .catch((err) => {
        setError(err.message);
        setPayslips([]);
      });
  }, [API]);

  useEffect(() => {
    if (!selectedId) return undefined;
    let cancelled = false;
    fetchMyPayslip(API, selectedId)
      .then((data) => { if (!cancelled) { setDetail(data); setError(""); } })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [API, selectedId]);

  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const card = `rounded-xl border ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-white"}`;

  return (
    <AppShell
      isDarkMode={isDarkMode}
      onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      title="My Payslips"
      subtitle="Payslips released to you by HR and Accounting."
      icon={Receipt}
    >
      <div className="p-5 md:p-6">
        {error && (
          <div className={`mb-4 flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`} role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {payslips === null ? (
          <div className={`flex items-center gap-2 text-sm ${muted}`}><Loader className="h-4 w-4 animate-spin" /> Loading payslips…</div>
        ) : payslips.length === 0 ? (
          <div className={`${card} flex flex-col items-center gap-2 px-6 py-12 text-center`}>
            <FileText className={`h-10 w-10 ${muted}`} />
            <p className={`font-semibold ${strong}`}>No payslips yet</p>
            <p className={`max-w-md text-sm ${muted}`}>When payroll for a pay period is released, your payslip will appear here and you will get a notification.</p>
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
            <nav className={`${card} payslip-no-print h-fit overflow-hidden`} aria-label="Pay periods">
              <p className={`border-b px-4 py-3 text-xs font-semibold uppercase tracking-wide ${muted} ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
                Pay periods
              </p>
              <ul className="max-h-[32rem] overflow-y-auto">
                {payslips.map((payslip) => {
                  const active = payslip.id === selectedId;
                  return (
                    <li key={payslip.id}>
                      <button
                        type="button"
                        onClick={() => setSearchParams({ id: String(payslip.id) })}
                        aria-current={active ? "true" : undefined}
                        className={`flex w-full items-center justify-between gap-3 border-l-4 px-4 py-3 text-left text-sm transition-colors ${
                          active
                            ? isDarkMode ? "border-emerald-400 bg-slate-800" : "border-emerald-600 bg-emerald-50"
                            : isDarkMode ? "border-transparent hover:bg-slate-800" : "border-transparent hover:bg-slate-50"
                        }`}
                      >
                        <span>
                          <span className={`block font-medium ${strong}`}>{formatPeriod(payslip.payPeriodStart, payslip.payPeriodEnd)}</span>
                          <span className={`block text-xs ${muted}`}>{payslip.payFrequency === "semi_monthly" ? "Semi-monthly" : "Monthly"}</span>
                        </span>
                        <span className={`tabular-nums font-semibold ${strong}`}>{formatMoney(payslip.netSalary)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <div>
              {detail?.payslip?.id !== selectedId && !detail ? (
                <div className={`flex items-center gap-2 text-sm ${muted}`}><Loader className="h-4 w-4 animate-spin" /> Loading payslip…</div>
              ) : detail ? (
                <PayslipView payslip={detail.payslip} employee={detail.employee} isDarkMode={isDarkMode} />
              ) : null}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
