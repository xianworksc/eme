import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertCircle, FileText, Loader, Receipt } from "lucide-react";
import AppShell from "../components/AppShell";
import PayslipView from "../components/PayslipView";
import { fetchMyPayslips, formatMoney, formatMonthKey, payslipMonthKey } from "../utils/payroll";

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
  const [employee, setEmployee] = useState(null);
  const [error, setError] = useState("");

  // One payslip per month: the 1st–15th and 16th–end halves together.
  const months = useMemo(() => {
    const groups = new Map();
    for (const payslip of payslips || []) {
      const key = payslipMonthKey(payslip);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(payslip);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([key, items]) => ({
        key,
        items,
        net: items.reduce((total, item) => total + Number(item.netSalary || 0), 0),
        halves: items.filter((item) => item.payFrequency === "semi_monthly").length
      }));
  }, [payslips]);

  // ?month=2026-11, or ?id=<payslip id> from older links and notifications.
  const requestedId = Number(searchParams.get("id")) || null;
  const requestedMonth = searchParams.get("month")
    || (requestedId ? payslipMonthKey((payslips || []).find((item) => item.id === requestedId)) : "");
  const selected = months.find((month) => month.key === requestedMonth) || months[0] || null;

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  useEffect(() => {
    fetchMyPayslips(API)
      .then((data) => {
        setPayslips(data.payslips || []);
        setEmployee(data.employee || null);
      })
      .catch((err) => {
        setError(err.message);
        setPayslips([]);
      });
  }, [API]);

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
          <div className="grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
            <nav className={`${card} payslip-no-print h-fit overflow-hidden`} aria-label="Payslip months">
              <p className={`border-b px-4 py-3 text-xs font-semibold uppercase tracking-wide ${muted} ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
                Months
              </p>
              <ul className="max-h-[32rem] overflow-y-auto">
                {months.map((month) => {
                  const active = month.key === selected?.key;
                  return (
                    <li key={month.key}>
                      <button
                        type="button"
                        onClick={() => setSearchParams({ month: month.key })}
                        aria-current={active ? "true" : undefined}
                        className={`flex w-full items-center justify-between gap-3 border-l-4 px-4 py-3 text-left text-sm transition-colors ${
                          active
                            ? isDarkMode ? "border-emerald-400 bg-slate-800" : "border-emerald-600 bg-emerald-50"
                            : isDarkMode ? "border-transparent hover:bg-slate-800" : "border-transparent hover:bg-slate-50"
                        }`}
                      >
                        <span>
                          <span className={`block whitespace-nowrap font-medium ${strong}`}>{formatMonthKey(month.key)}</span>
                          <span className={`block text-xs ${muted}`}>
                            {month.halves === 0 ? "Monthly" : month.halves >= 2 ? "1st & 2nd half" : month.items.some((item) => Number(String(item.payPeriodStart).slice(8, 10)) <= 15) ? "1st half · 2nd half pending" : "2nd half"}
                          </span>
                        </span>
                        <span className={`whitespace-nowrap text-sm tabular-nums font-semibold ${strong}`}>{formatMoney(month.net)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <div className="min-w-0">
              {selected && <PayslipView payslips={selected.items} employee={employee} isDarkMode={isDarkMode} />}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
