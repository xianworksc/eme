import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, HandCoins, Info, Loader, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import AppShell from "../components/AppShell";
import { getAuthUserFromToken } from "../utils/authSession";
import { DEPARTMENTS, formatDepartmentLabel } from "../utils/departments";
import { DEDUCTION_GROUPS, deductionTypeLabel, deductionTypesOf } from "../utils/deductionTypes";
import { usePayslipSettings } from "../utils/organization";
import {
  CATEGORY_LABELS,
  createEmployeeDeduction,
  deleteEmployeeDeduction,
  fetchDeductionEmployees,
  fetchEmployeeDeductions,
  formatMoney,
  updateEmployeeDeduction
} from "../utils/payroll";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const formatMonth = (value) => {
  const [year, month] = String(value || "").split("-");
  return MONTHS[Number(month) - 1] ? `${MONTHS[Number(month) - 1]} ${year}` : "";
};
const currentMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
};
const monthsBetween = (start, end) => {
  const [y1, m1] = String(start).split("-").map(Number);
  const [y2, m2] = String(end).split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1) + 1;
};

/** Active / upcoming / ended / paused for this month. */
const statusOf = (deduction, month) => {
  if (!deduction.active) return { id: "paused", label: "Paused" };
  if (deduction.startMonth > month) return { id: "upcoming", label: `Starts ${formatMonth(deduction.startMonth)}` };
  if (deduction.endMonth && deduction.endMonth < month) return { id: "ended", label: "Ended" };
  return { id: "active", label: "Active" };
};

const emptyForm = () => ({
  id: null,
  typeId: "",
  monthlyAmount: "",
  reference: "",
  startMonth: currentMonth(),
  endMonth: "",
  dateIncurred: "",
  remarks: "",
  active: true
});

/**
 * Loans and other standing deductions per employee (GSIS / Pag-IBIG loans,
 * Land Bank, cooperative, …). Batch payroll takes the active ones every pay
 * period in GAA order without going below the minimum net take-home pay.
 */
export default function LoanDeductions() {
  const API = import.meta.env.VITE_API_URL;
  const authUser = getAuthUserFromToken();
  const role = String(authUser?.role || "").toLowerCase();
  const lockedOffice = role === "hr" ? String(authUser?.campus || "").toLowerCase() : "";
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const saved = localStorage.getItem("theme");
    if (saved) return saved === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const settings = usePayslipSettings();
  const types = deductionTypesOf(settings);
  const month = currentMonth();

  const [office, setOffice] = useState(lockedOffice || "all");
  const [search, setSearch] = useState("");
  const [employees, setEmployees] = useState(null);
  const [loadingList, setLoadingList] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  const loadEmployees = useCallback(async () => {
    setLoadingList(true);
    setError("");
    try {
      const data = await fetchDeductionEmployees(API, { campus: lockedOffice || (office === "all" ? "" : office), month });
      setEmployees(data.employees || []);
    } catch (err) {
      setError(err.message || "Failed to load employees.");
    } finally {
      setLoadingList(false);
    }
  }, [API, lockedOffice, office, month]);

  useEffect(() => { loadEmployees(); }, [loadEmployees]);

  const loadDetail = useCallback(async (id) => {
    if (!id) return;
    setLoadingDetail(true);
    setError("");
    try {
      setDetail(await fetchEmployeeDeductions(API, id));
    } catch (err) {
      setError(err.message || "Failed to load deductions.");
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, [API]);

  const selectEmployee = (id) => {
    setSelectedId(id);
    setForm(null);
    setNotice("");
    loadDetail(id);
  };

  const visibleEmployees = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (employees || []).filter((employee) => !query
      || employee.employeeName.toLowerCase().includes(query)
      || employee.employeeBiometricId.toLowerCase().includes(query));
  }, [employees, search]);

  const totals = useMemo(() => (employees || []).reduce((sum, employee) => ({
    people: sum.people + (employee.activeCount ? 1 : 0),
    amount: sum.amount + employee.monthlyTotal
  }), { people: 0, amount: 0 }), [employees]);

  const editDeduction = (deduction) => {
    setNotice("");
    setForm({
      id: deduction.id,
      typeId: deduction.typeId,
      monthlyAmount: String(deduction.monthlyAmount),
      reference: deduction.reference || "",
      startMonth: deduction.startMonth,
      endMonth: deduction.endMonth || "",
      dateIncurred: String(deduction.dateIncurred || "").slice(0, 10),
      remarks: deduction.remarks || "",
      active: deduction.active !== false
    });
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!form.typeId) return setError("Choose a deduction type.");
    if (!(Number(form.monthlyAmount) > 0)) return setError("Enter the monthly amount.");
    if (!form.startMonth) return setError("Choose the first month to deduct.");
    if (form.endMonth && form.endMonth < form.startMonth) return setError("The end month cannot be before the start month.");
    setSaving(true);
    const body = {
      typeId: form.typeId,
      monthlyAmount: Number(form.monthlyAmount),
      reference: form.reference,
      startMonth: form.startMonth,
      endMonth: form.endMonth || null,
      dateIncurred: form.dateIncurred || null,
      remarks: form.remarks,
      active: form.active
    };
    try {
      if (form.id) await updateEmployeeDeduction(API, form.id, body);
      else await createEmployeeDeduction(API, { ...body, employeeBiometricId: selectedId });
      setNotice(form.id ? "Deduction saved." : "Deduction added. It will be taken on payslips from its start month.");
      setForm(null);
      await Promise.all([loadDetail(selectedId), loadEmployees()]);
    } catch (err) {
      setError(err.message || "Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (deduction) => {
    const label = deductionTypeLabel(types, deduction.typeId);
    if (!window.confirm(`Remove "${label}"? Payslips already made keep their amounts. To stop a loan that was paid off, you can also set its end month instead.`)) return;
    setError("");
    try {
      await deleteEmployeeDeduction(API, deduction.id);
      setNotice("Deduction removed.");
      if (form?.id === deduction.id) setForm(null);
      await Promise.all([loadDetail(selectedId), loadEmployees()]);
    } catch (err) {
      setError(err.message || "Failed to remove.");
    }
  };

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const card = `rounded-xl border ${isDarkMode ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-white"}`;
  const rule = isDarkMode ? "border-slate-700" : "border-slate-200";
  const labelClass = `mb-1 block text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-600"}`;
  const inputClass = `w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 ${isDarkMode ? "border-slate-600 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-900"}`;
  const primaryButton = "inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60";
  const secondaryButton = `inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`;
  const statusClass = {
    active: isDarkMode ? "bg-emerald-500/15 text-emerald-200" : "bg-emerald-100 text-emerald-800",
    upcoming: isDarkMode ? "bg-sky-500/15 text-sky-200" : "bg-sky-100 text-sky-800",
    ended: isDarkMode ? "bg-slate-600/40 text-slate-300" : "bg-slate-100 text-slate-600",
    paused: isDarkMode ? "bg-amber-500/15 text-amber-200" : "bg-amber-100 text-amber-800"
  };

  const selectedEmployee = detail?.employee;
  const deductions = detail?.deductions || [];
  const formType = form ? types.find((type) => type.id === form.typeId) : null;
  const termMonths = form?.startMonth && form?.endMonth && form.endMonth >= form.startMonth ? monthsBetween(form.startMonth, form.endMonth) : null;

  return (
    <AppShell
      isDarkMode={isDarkMode}
      onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      title="Loans & Deductions"
      subtitle="GSIS and Pag-IBIG loans, bank and cooperative loans and other authorized deductions, taken automatically on every payslip."
      icon={HandCoins}
    >
      <div className="space-y-5 p-5 md:p-6">
        <section className={`${card} flex gap-3 p-4 text-sm`} aria-label="How deductions are taken">
          <Info className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div className={isDarkMode ? "text-slate-300" : "text-slate-700"}>
            <p className={`font-semibold ${strong}`}>How payroll takes these deductions (GAA, Authorized Deductions)</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5">
              <li>Withholding tax and the GSIS, PhilHealth and Pag-IBIG contributions are always deducted first.</li>
              <li>Then GSIS and Pag-IBIG loans, then all other loans in the order they were incurred (date on the Authority to Deduct).</li>
              <li>
                A deduction that would bring net take-home pay below <strong>{formatMoney(settings.minimumNetPay ?? 5000)}</strong> a month is not taken (it is never split) and is printed on the payslip as an undeducted obligation.
              </li>
            </ol>
            <p className={`mt-1 text-xs ${muted}`}>Half-month payslips take half of each monthly amount. Reviewers can still adjust any amount before creating payslips.</p>
          </div>
        </section>

        {error && (
          <div role="alert" className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`}>
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </div>
        )}
        {notice && (
          <div role="status" className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${isDarkMode ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {notice}
          </div>
        )}

        <div className="grid gap-5 xl:grid-cols-[22rem_minmax(0,1fr)]">
          {/* Employees */}
          <section className={`${card} flex max-h-[44rem] flex-col`} aria-label="Employees">
            <div className={`space-y-3 border-b p-4 ${rule}`}>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className={labelClass}>Office</span>
                  {lockedOffice ? (
                    <span className={`${inputClass} block truncate`}>{formatDepartmentLabel(lockedOffice)}</span>
                  ) : (
                    <select className={inputClass} value={office} onChange={(event) => setOffice(event.target.value)}>
                      <option value="all">All offices</option>
                      {DEPARTMENTS.map((department) => <option key={department.value} value={department.value}>{department.label}</option>)}
                    </select>
                  )}
                </label>
                <div>
                  <label htmlFor="loan-deductions-search" className={labelClass}>Search employee</label>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input id="loan-deductions-search" className={`${inputClass} pl-8`} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or ID" />
                  </div>
                </div>
              </div>
              {employees && (
                <p className={`text-xs ${muted}`}>
                  {totals.people} of {employees.length} employee{employees.length === 1 ? "" : "s"} with deductions in {formatMonth(month)} · {formatMoney(totals.amount)} a month
                </p>
              )}
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {loadingList && !employees && <li className={`p-4 text-sm ${muted}`}><Loader className="mr-2 inline h-4 w-4 animate-spin" />Loading…</li>}
              {employees && visibleEmployees.length === 0 && <li className={`p-4 text-sm ${muted}`}>No employees match.</li>}
              {visibleEmployees.map((employee) => {
                const active = employee.employeeBiometricId === selectedId;
                return (
                  <li key={employee.employeeBiometricId}>
                    <button
                      type="button"
                      onClick={() => selectEmployee(employee.employeeBiometricId)}
                      aria-current={active ? "true" : undefined}
                      className={`flex w-full items-center justify-between gap-3 border-b px-4 py-3 text-left text-sm transition-colors ${rule} ${active ? (isDarkMode ? "bg-emerald-500/15" : "bg-emerald-50") : (isDarkMode ? "hover:bg-slate-700/50" : "hover:bg-slate-50")}`}
                    >
                      <span className="min-w-0">
                        <span className={`block truncate font-medium ${strong}`}>{employee.employeeName}</span>
                        <span className={`block truncate text-xs ${muted}`}>{employee.employeeBiometricId} · {CATEGORY_LABELS[employee.employeeCategory] || "Regular"} · {formatDepartmentLabel(employee.campus)}</span>
                      </span>
                      <span className="shrink-0 text-right text-xs">
                        {employee.activeCount ? (
                          <>
                            <span className={`block font-semibold tabular-nums ${strong}`}>{formatMoney(employee.monthlyTotal)}</span>
                            <span className={muted}>{employee.activeCount} active</span>
                          </>
                        ) : <span className={muted}>None</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Selected employee */}
          <section className={`${card} min-w-0`} aria-label="Deductions of the selected employee">
            {!selectedId ? (
              <div className={`p-10 text-center text-sm ${muted}`}>
                <HandCoins className="mx-auto mb-2 h-8 w-8 text-emerald-600" />
                Choose an employee to see and add their loans and deductions.
              </div>
            ) : loadingDetail && !detail ? (
              <div className={`p-10 text-center text-sm ${muted}`}><Loader className="mr-2 inline h-4 w-4 animate-spin" />Loading…</div>
            ) : selectedEmployee ? (
              <div>
                <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 ${rule}`}>
                  <div>
                    <h2 className={`text-lg font-semibold ${strong}`}>{selectedEmployee.CompleteName}</h2>
                    <p className={`text-xs ${muted}`}>{selectedEmployee.employeeBiometricId} · {selectedEmployee.position || "No position"} · {formatDepartmentLabel(selectedEmployee.campus)}</p>
                  </div>
                  {!form && (
                    <button type="button" className={primaryButton} onClick={() => { setNotice(""); setForm(emptyForm()); }}>
                      <Plus className="h-4 w-4" /> Add deduction
                    </button>
                  )}
                </div>

                {form && (
                  <form onSubmit={handleSave} className={`space-y-4 border-b p-5 ${rule} ${isDarkMode ? "bg-slate-900/40" : "bg-slate-50"}`} aria-label={form.id ? "Edit deduction" : "Add deduction"}>
                    <div className="flex items-center justify-between">
                      <h3 className={`font-semibold ${strong}`}>{form.id ? "Edit deduction" : "Add deduction"}</h3>
                      <button type="button" className={`rounded-md p-1 ${muted} hover:bg-slate-500/10`} onClick={() => setForm(null)} aria-label="Close form"><X className="h-4 w-4" /></button>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                      <label className="block md:col-span-2">
                        <span className={labelClass}>Deduction type</span>
                        <select className={inputClass} value={form.typeId} onChange={(event) => setForm({ ...form, typeId: event.target.value })} required>
                          <option value="">Choose…</option>
                          {DEDUCTION_GROUPS.map((group) => {
                            const options = types.filter((type) => type.group === group.id && (type.active !== false || type.id === form.typeId));
                            return options.length ? (
                              <optgroup key={group.id} label={group.label}>
                                {options.map((type) => <option key={type.id} value={type.id}>{type.label}</option>)}
                              </optgroup>
                            ) : null;
                          })}
                        </select>
                        {formType && (
                          <span className={`mt-1 block text-xs ${muted}`}>
                            {formType.group === "other"
                              ? "Taken after GSIS and Pag-IBIG, in the order incurred, only while net pay stays above the minimum."
                              : `${formType.group === "gsis" ? "GSIS" : "Pag-IBIG"} deductions are taken first, right after tax and contributions.`}
                          </span>
                        )}
                      </label>
                      <label className="block">
                        <span className={labelClass}>Monthly amount (₱)</span>
                        <input type="number" min="0.01" step="0.01" className={inputClass} value={form.monthlyAmount} onChange={(event) => setForm({ ...form, monthlyAmount: event.target.value })} placeholder="e.g. 2500.00" required />
                        <span className={`mt-1 block text-xs ${muted}`}>The monthly amortization; half is taken on each half-month payslip.</span>
                      </label>
                      <label className="block">
                        <span className={labelClass}>Reference / loan no. (optional)</span>
                        <input className={inputClass} value={form.reference} maxLength={80} onChange={(event) => setForm({ ...form, reference: event.target.value })} placeholder="e.g. MPL-2026-00123" />
                      </label>
                      <label className="block">
                        <span className={labelClass}>Start month</span>
                        <input type="month" className={inputClass} value={form.startMonth} onChange={(event) => setForm({ ...form, startMonth: event.target.value })} required />
                      </label>
                      <label className="block">
                        <span className={labelClass}>End month (optional)</span>
                        <input type="month" className={inputClass} value={form.endMonth} min={form.startMonth || undefined} onChange={(event) => setForm({ ...form, endMonth: event.target.value })} />
                        <span className={`mt-1 block text-xs ${muted}`}>
                          {termMonths ? `${termMonths} month${termMonths === 1 ? "" : "s"} · ${formatMoney(termMonths * Number(form.monthlyAmount || 0))} in total` : "Leave blank to deduct every month until it is ended."}
                        </span>
                      </label>
                      <label className="block">
                        <span className={labelClass}>Date incurred (optional)</span>
                        <input type="date" className={inputClass} value={form.dateIncurred} onChange={(event) => setForm({ ...form, dateIncurred: event.target.value })} />
                        <span className={`mt-1 block text-xs ${muted}`}>Date of the Authority to Deduct; older obligations are taken first. Defaults to the start month.</span>
                      </label>
                      <label className="block">
                        <span className={labelClass}>Remarks (optional)</span>
                        <input className={inputClass} value={form.remarks} maxLength={300} onChange={(event) => setForm({ ...form, remarks: event.target.value })} placeholder="e.g. Authority to Deduct dated Jan 5, 2026" />
                      </label>
                      <label className="inline-flex items-center gap-2 text-sm md:col-span-2">
                        <input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
                        <span className={strong}>Deduct on payslips</span>
                        <span className={`text-xs ${muted}`}>(untick to pause without deleting)</span>
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="submit" className={primaryButton} disabled={saving}>
                        {saving ? <Loader className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                        {form.id ? "Save deduction" : "Add deduction"}
                      </button>
                      <button type="button" className={secondaryButton} onClick={() => setForm(null)}>Cancel</button>
                    </div>
                  </form>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[34rem] text-sm">
                    <thead>
                      <tr className={`border-b text-left text-xs uppercase tracking-wide ${muted} ${rule}`}>
                        <th className="px-5 py-2">Deduction</th>
                        <th className="px-3 py-2 text-right">Monthly</th>
                        <th className="px-3 py-2">Months deducted</th>
                        <th className="px-3 py-2"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {deductions.length === 0 && (
                        <tr><td colSpan={4} className={`px-5 py-8 text-center ${muted}`}>No loans or deductions yet.</td></tr>
                      )}
                      {deductions.map((deduction) => {
                        const status = statusOf(deduction, month);
                        const type = types.find((item) => item.id === deduction.typeId);
                        return (
                          <tr key={deduction.id} className={`border-b ${rule}`}>
                            <td className="px-5 py-3">
                              <p className={`font-medium ${strong}`}>{type?.label || deduction.typeId}</p>
                              <p className={`text-xs ${muted}`}>
                                {type ? (type.group === "other" ? "Other lender" : type.group === "gsis" ? "GSIS" : "Pag-IBIG") : "Type removed"}
                                {deduction.reference ? ` · ${deduction.reference}` : ""}
                                {deduction.remarks ? ` · ${deduction.remarks}` : ""}
                              </p>
                              {deduction.dateIncurred && <p className={`text-xs ${muted}`}>Incurred {String(deduction.dateIncurred).slice(0, 10)}</p>}
                            </td>
                            <td className={`px-3 py-3 text-right font-semibold tabular-nums ${strong}`}>{formatMoney(deduction.monthlyAmount)}</td>
                            <td className={`px-3 py-3 ${strong}`}>
                              <span className="whitespace-nowrap">{formatMonth(deduction.startMonth)} –</span>{" "}
                              <span className="whitespace-nowrap">{deduction.endMonth ? formatMonth(deduction.endMonth) : <span className={muted}>no end month</span>}</span>
                              <span className={`mt-1 block w-fit rounded-full px-2 py-0.5 text-xs font-medium ${statusClass[status.id]}`}>{status.label}</span>
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex justify-end gap-1">
                                <button type="button" className={`rounded-md p-1.5 ${muted} hover:bg-slate-500/10`} onClick={() => editDeduction(deduction)} aria-label={`Edit ${type?.label || "deduction"}`}><Pencil className="h-4 w-4" /></button>
                                <button type="button" className="rounded-md p-1.5 text-red-600 hover:bg-red-500/10" onClick={() => handleDelete(deduction)} aria-label={`Remove ${type?.label || "deduction"}`}><Trash2 className="h-4 w-4" /></button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
