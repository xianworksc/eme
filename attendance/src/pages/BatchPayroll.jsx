import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  Layers,
  Loader,
  RefreshCw,
  Send,
  Trash2,
  X,
  XCircle
} from "lucide-react";
import { Link } from "react-router-dom";
import AppShell from "../components/AppShell";
import PayslipView from "../components/PayslipView";
import { usePayslipSettings } from "../utils/organization";
import { deductionTypeLabel, deductionTypesOf } from "../utils/deductionTypes";
import { getAuthUserFromToken } from "../utils/authSession";
import { DEPARTMENTS, formatDepartmentLabel } from "../utils/departments";
import {
  CATEGORY_LABELS,
  MONTH_OPTIONS,
  changedOverrides,
  createPayrollBatch,
  defaultBatchPeriod,
  discardPayslipDrafts,
  fetchPayrollBatchRecords,
  formatMoney,
  formatPeriod,
  previewPayrollBatch,
  releasePayslips,
  payPeriod,
  semiMonthlyPeriod
} from "../utils/payroll";

const STEPS = ["Choose pay period", "Review & edit", "Create drafts", "Release to employees"];
const ROW_FILTERS = [
  { id: "all", label: "All" },
  { id: "attention", label: "Needs attention" },
  { id: "ready", label: "Ready" },
  { id: "exists", label: "Already created" }
];
const MANUAL_DEDUCTIONS = [
  { key: "gsisDeduction", label: "GSIS" },
  { key: "sssDeduction", label: "SSS" },
  { key: "philhealthDeduction", label: "PhilHealth" },
  { key: "pagibigDeduction", label: "Pag-IBIG" },
  { key: "taxDeduction", label: "Tax" }
];

const governmentTotal = (c) => Number(c?.gsisDeduction || 0) + Number(c?.sssDeduction || 0) + Number(c?.philhealthDeduction || 0) + Number(c?.pagibigDeduction || 0);

/**
 * Batch payroll (monthly by default, or a half month): load every employee for a pay period, review
 * and adjust each suggested payslip, save the batch as drafts, then release
 * the payslips to the employees' accounts.
 */
export default function BatchPayroll() {
  const API = import.meta.env.VITE_API_URL;
  const authUser = getAuthUserFromToken();
  const role = String(authUser?.role || "").toLowerCase();
  const lockedOffice = role === "hr" ? String(authUser?.campus || "").toLowerCase() : "";
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");
    if (savedTheme) return savedTheme === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [tab, setTab] = useState("prepare");
  const [periodInput, setPeriodInput] = useState(defaultBatchPeriod);
  const [office, setOffice] = useState(lockedOffice || "all");
  const [category, setCategory] = useState("all");
  const [batch, setBatch] = useState(null);
  const [edits, setEdits] = useState({});
  const [excluded, setExcluded] = useState(() => new Set());
  const [expanded, setExpanded] = useState(() => new Set());
  const [recalculating, setRecalculating] = useState(() => new Set());
  const [rowFilter, setRowFilter] = useState("all");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [records, setRecords] = useState(null);
  const [selectedRecords, setSelectedRecords] = useState(() => new Set());
  const [viewRecord, setViewRecord] = useState(null);
  // The other half of the month for the payslip being viewed (the payslip
  // shows the whole month).
  const [viewCompanion, setViewCompanion] = useState(null);
  const payslipSettings = usePayslipSettings();
  const peraSetting = payslipSettings.pera;
  const deductionTypes = deductionTypesOf(payslipSettings);
  const peraGroups = { regular: "regular", cos: "COS", job_order: "job order" };
  const timers = useRef({});
  const requestSeq = useRef({});

  const period = useMemo(() => payPeriod(periodInput.year, periodInput.month, periodInput.half), [periodInput]);
  const peraHint = Number(peraSetting.monthlyAmount) > 0 && peraSetting.categories.length
    ? `PERA is ${formatMoney(peraSetting.monthlyAmount)} a month for ${peraSetting.categories.map((id) => peraGroups[id] || id).join(", ")} staff, paid in full with the first half${period.half === 2 ? " (none on this 2nd-half payslip)" : ""} (set by the admin in Settings).`
    : "No PERA is paid (set by the admin in Settings).";
  const campusParam = lockedOffice || (office === "all" ? "" : office);

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), []);

  useEffect(() => {
    setViewCompanion(null);
    if (!viewRecord || viewRecord.payFrequency !== "semi_monthly") return undefined;
    const [year, month, day] = String(viewRecord.payPeriodStart).slice(0, 10).split("-").map(Number);
    const other = semiMonthlyPeriod(year, month, day <= 15 ? 2 : 1);
    let cancelled = false;
    fetchPayrollBatchRecords(API, { start: other.start, end: other.end, campus: viewRecord.campus })
      .then((data) => {
        if (cancelled) return;
        const match = (data.records || []).find((record) => record.employeeBiometricId === viewRecord.employeeBiometricId);
        setViewCompanion(match || null);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [API, viewRecord]);

  // A different period/office/category means a different batch.
  useEffect(() => {
    setBatch(null);
    setEdits({});
    setExcluded(new Set());
    setExpanded(new Set());
    setRecords(null);
    setSelectedRecords(new Set());
  }, [period.start, period.end, campusParam, category]);

  const loadRecords = async () => {
    setBusy((current) => current || "records");
    try {
      const data = await fetchPayrollBatchRecords(API, { start: period.start, end: period.end, campus: campusParam });
      setRecords(data.records || []);
      setSelectedRecords(new Set());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy((current) => (current === "records" ? "" : current));
    }
  };

  useEffect(() => {
    if (tab === "saved" && records === null) loadRecords();
    // loadRecords only depends on values already in the effect's deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, records, period.start, campusParam]);

  const loadBatch = async () => {
    setBusy("loading");
    setError("");
    setNotice(null);
    try {
      const data = await previewPayrollBatch(API, {
        year: period.year,
        month: period.month,
        half: period.half,
        campus: campusParam || undefined,
        employeeCategory: category === "all" ? undefined : category
      });
      setBatch(data);
      setEdits({});
      setExpanded(new Set());
      // Rows that cannot be created, or that would pay nothing, start unselected.
      setExcluded(new Set(data.rows
        .filter((row) => !row.canCreate || row.flags.some((flag) => flag.code === "zero_pay"))
        .map((row) => row.employeeBiometricId)));
      setRowFilter("all");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  const recalculateRow = (id, nextEdits) => {
    clearTimeout(timers.current[id]);
    timers.current[id] = setTimeout(async () => {
      const row = batch?.rows.find((item) => item.employeeBiometricId === id);
      if (!row) return;
      const seq = (requestSeq.current[id] || 0) + 1;
      requestSeq.current[id] = seq;
      setRecalculating((current) => new Set(current).add(id));
      try {
        const data = await previewPayrollBatch(API, {
          year: period.year,
          month: period.month,
          half: period.half,
          campus: campusParam || undefined,
          employeeBiometricIds: [id],
          overrides: { [id]: changedOverrides(nextEdits, row.suggested) }
        });
        if (requestSeq.current[id] !== seq) return;
        const updated = data.rows[0];
        if (!updated) return;
        setBatch((current) => current && ({
          ...current,
          rows: current.rows.map((item) => (item.employeeBiometricId === id ? updated : item))
        }));
        setExcluded((current) => {
          const next = new Set(current);
          if (!updated.canCreate) next.add(id);
          return next;
        });
      } catch (err) {
        setError(err.message);
      } finally {
        if (requestSeq.current[id] === seq) {
          setRecalculating((current) => {
            const next = new Set(current);
            next.delete(id);
            return next;
          });
        }
      }
    }, 450);
  };

  const editRow = (id, field, value) => {
    const nextEdits = { ...(edits[id] || {}), [field]: value };
    setEdits((current) => ({ ...current, [id]: nextEdits }));
    if (field !== "remarks") recalculateRow(id, nextEdits);
  };

  const resetRow = (id) => {
    setEdits((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    recalculateRow(id, {});
  };

  const fieldValue = (row, field) => {
    const edit = edits[row.employeeBiometricId]?.[field];
    if (edit !== undefined) return edit;
    if (row.overrides?.[field] !== undefined) return row.overrides[field];
    return row.suggested?.[field] ?? "";
  };

  const rows = useMemo(() => batch?.rows || [], [batch]);
  const includedRows = rows.filter((row) => row.canCreate && !excluded.has(row.employeeBiometricId));
  const totals = includedRows.reduce((sum, row) => {
    const c = row.computation || {};
    sum.gross += Number(c.grossSalary || 0) + Number(c.overtimePay || 0);
    sum.deductions += Number(c.totalDeduction || 0);
    sum.net += Number(c.netSalary || 0);
    sum.employer += Number(c.employerContribution || 0);
    return sum;
  }, { gross: 0, deductions: 0, net: 0, employer: 0 });
  const counts = {
    all: rows.length,
    attention: rows.filter((row) => row.flags.length > 0 && !row.existingRecordId).length,
    ready: rows.filter((row) => row.canCreate && row.flags.length === 0).length,
    exists: rows.filter((row) => row.existingRecordId).length
  };
  const visibleRows = rows.filter((row) => {
    if (rowFilter === "attention") return row.flags.length > 0 && !row.existingRecordId;
    if (rowFilter === "ready") return row.canCreate && row.flags.length === 0;
    if (rowFilter === "exists") return Boolean(row.existingRecordId);
    return true;
  });
  const selectableVisible = visibleRows.filter((row) => row.canCreate);
  const allVisibleIncluded = selectableVisible.length > 0 && selectableVisible.every((row) => !excluded.has(row.employeeBiometricId));

  const toggleInclude = (id) => setExcluded((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAllVisible = () => setExcluded((current) => {
    const next = new Set(current);
    selectableVisible.forEach((row) => (allVisibleIncluded ? next.add(row.employeeBiometricId) : next.delete(row.employeeBiometricId)));
    return next;
  });
  const toggleExpanded = (id) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const createDrafts = async () => {
    setConfirm(null);
    setBusy("creating");
    setError("");
    try {
      const result = await createPayrollBatch(API, {
        payPeriodStart: period.start,
        payPeriodEnd: period.end,
        campus: campusParam || undefined,
        rows: includedRows.map((row) => ({
          employeeBiometricId: row.employeeBiometricId,
          overrides: changedOverrides(edits[row.employeeBiometricId] || {}, row.suggested)
        }))
      });
      setNotice({
        tone: result.failed.length ? "amber" : "emerald",
        title: `${result.created.length} draft payslip${result.created.length === 1 ? "" : "s"} created for ${period.label}.`,
        lines: [
          result.skipped.length ? `${result.skipped.length} skipped (already had a payslip): ${result.skipped.map((row) => row.employeeName).join(", ")}.` : "",
          ...result.failed.map((row) => `${row.employeeName || row.employeeBiometricId}: ${row.message}`),
          "Review them under Saved payslips, then release them to the employees."
        ].filter(Boolean)
      });
      setBatch(null);
      setEdits({});
      setRecords(null);
      setTab("saved");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  const draftRecords = (records || []).filter((record) => record.payslipStatus !== "released");
  const selectedList = (records || []).filter((record) => selectedRecords.has(record.id));
  const selectedDrafts = selectedList.filter((record) => record.payslipStatus !== "released");
  const allDraftsSelected = draftRecords.length > 0 && draftRecords.every((record) => selectedRecords.has(record.id));

  const toggleRecord = (id) => setSelectedRecords((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAllDrafts = () => setSelectedRecords(allDraftsSelected ? new Set() : new Set(draftRecords.map((record) => record.id)));

  const releaseSelected = async () => {
    setConfirm(null);
    setBusy("releasing");
    setError("");
    try {
      const result = await releasePayslips(API, selectedDrafts.map((record) => record.id));
      const notNotified = result.released.filter((row) => !row.notified);
      setNotice({
        tone: notNotified.length ? "amber" : "emerald",
        title: `${result.released.length} payslip${result.released.length === 1 ? "" : "s"} released. Employees can now see them under My Payslips.`,
        lines: notNotified.length ? [`No account linked, not notified: ${notNotified.map((row) => row.employeeName).join(", ")}.`] : []
      });
      await loadRecords();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  const discardSelected = async () => {
    setConfirm(null);
    setBusy("discarding");
    setError("");
    try {
      const result = await discardPayslipDrafts(API, selectedDrafts.map((record) => record.id));
      setNotice({ tone: "slate", title: `${result.discarded.length} draft payslip${result.discarded.length === 1 ? "" : "s"} discarded.`, lines: ["You can prepare them again from Prepare payroll."] });
      await loadRecords();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  // ---- styling -----------------------------------------------------------
  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const card = `rounded-xl border ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-white"}`;
  const rule = isDarkMode ? "border-slate-700" : "border-slate-200";
  const inputClass = `rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-500/40 ${isDarkMode ? "border-slate-600 bg-slate-800 text-slate-100" : "border-slate-300 bg-white text-slate-900"}`;
  const cellInput = `w-20 rounded-md border px-2 py-1 text-right text-sm tabular-nums outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:opacity-50 ${isDarkMode ? "border-slate-600 bg-slate-800 text-slate-100" : "border-slate-300 bg-white text-slate-900"}`;
  const secondaryButton = `inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors disabled:opacity-60 ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`;
  const primaryButton = "inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60";
  const dangerButton = `inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors disabled:opacity-60 ${isDarkMode ? "border-red-500/40 text-red-300 hover:bg-red-500/10" : "border-red-300 text-red-700 hover:bg-red-50"}`;
  const toneClass = (tone) => ({
    emerald: isDarkMode ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800",
    amber: isDarkMode ? "border-amber-500/30 bg-amber-500/10 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-800",
    red: isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700",
    slate: isDarkMode ? "border-slate-600 bg-slate-800 text-slate-200" : "border-slate-200 bg-slate-50 text-slate-700"
  })[tone];
  const pill = (tone) => ({
    emerald: isDarkMode ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-700",
    amber: isDarkMode ? "bg-amber-500/15 text-amber-300" : "bg-amber-50 text-amber-700",
    red: isDarkMode ? "bg-red-500/15 text-red-300" : "bg-red-50 text-red-700",
    slate: isDarkMode ? "bg-slate-600/40 text-slate-200" : "bg-slate-100 text-slate-600"
  })[tone];

  const step = tab === "saved" ? 3 : batch ? 1 : 0;

  const renderFlags = (row) => {
    if (row.existingRecordId) return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${pill("slate")}`}>Already created</span>;
    const blocking = row.flags.filter((flag) => flag.level === "block");
    const warnings = row.flags.filter((flag) => flag.level === "warn");
    if (!row.flags.length) return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${pill("emerald")}`}><CheckCircle2 className="h-3 w-3" />Ready</span>;
    return (
      <span className="flex flex-col items-start gap-1">
        {blocking.length > 0 && <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${pill("red")}`} title={blocking.map((flag) => flag.message).join("\n")}><XCircle className="h-3 w-3" />Fix needed</span>}
        {warnings.length > 0 && <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${pill("amber")}`} title={warnings.map((flag) => flag.message).join("\n")}><AlertTriangle className="h-3 w-3" />{warnings.length} to check</span>}
      </span>
    );
  };

  const renderDetail = (row) => {
    const id = row.employeeBiometricId;
    const c = row.computation || {};
    const isJo = row.employeeCategory === "job_order";
    const autoDeductions = Boolean(fieldValue(row, "autoGovernmentDeductions"));
    const disabled = !row.canCreate && !row.flags.some((flag) => flag.code === "invalid_edit" || flag.code === "error");
    return (
      <div className={`grid gap-4 px-4 py-4 text-sm lg:grid-cols-3 ${isDarkMode ? "bg-slate-900/60" : "bg-slate-50"}`}>
        <div className="space-y-2">
          <p className={`text-xs font-semibold uppercase tracking-wide ${muted}`}>Attendance in this period</p>
          <ul className={`space-y-1 ${strong}`}>
            <li>Workdays: {row.attendance.workingDays} · Present: {row.attendance.presentDays}</li>
            <li>Absent (no record, not on leave): {row.attendance.absentDays}</li>
            <li>Paid leave: {row.attendance.approvedPaidLeaveDays} · Unpaid leave: {row.attendance.unpaidLeaveDays}</li>
            {row.attendance.pendingLeaveDays > 0 && <li>Pending leave: {row.attendance.pendingLeaveDays}</li>}
            {row.attendance.unresolvedAttendanceDays > 0 && <li>No upload / unverified: {row.attendance.unresolvedAttendanceDays}</li>}
            <li>Late: {row.attendance.lateDays} day(s) · Undertime: {row.attendance.undertimeMinutes} min</li>
          </ul>
          {row.flags.length > 0 && (
            <ul className="space-y-1 pt-1">
              {row.flags.map((flag) => (
                <li key={flag.code} className={`flex items-start gap-1.5 text-xs ${flag.level === "block" ? (isDarkMode ? "text-red-300" : "text-red-700") : (isDarkMode ? "text-amber-300" : "text-amber-700")}`}>
                  {flag.level === "block" ? <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />}
                  {flag.message}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-3">
          <p className={`text-xs font-semibold uppercase tracking-wide ${muted}`}>Adjust</p>
          {isJo ? (
            <div className="flex flex-wrap gap-3">
              <label className="space-y-1">
                <span className={`block text-xs ${muted}`}>Days paid</span>
                <input type="number" min="0" step="0.5" className={cellInput} value={fieldValue(row, "paidDays")} disabled={disabled} onChange={(event) => editRow(id, "paidDays", event.target.value)} aria-label={`Days paid for ${row.employeeName}`} />
              </label>
              <label className="space-y-1">
                <span className={`block text-xs ${muted}`}>Daily rate</span>
                <input type="number" min="0" step="0.01" className={cellInput} value={fieldValue(row, "dailyRate")} disabled={disabled} onChange={(event) => editRow(id, "dailyRate", event.target.value)} aria-label={`Daily rate for ${row.employeeName}`} />
              </label>
            </div>
          ) : (
            <label className="block space-y-1">
              <span className={`block text-xs ${muted}`}>Days deducted (absent / leave without pay)</span>
              <input type="number" min="0" step="0.5" className={cellInput} value={fieldValue(row, "deductedDays")} disabled={disabled} onChange={(event) => editRow(id, "deductedDays", event.target.value)} aria-label={`Days deducted for ${row.employeeName}`} />
              {Number(c.absenceDeduction) > 0 && <span className={`block text-xs ${muted}`}>Deduction: {formatMoney(c.absenceDeduction)}</span>}
            </label>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-1">
              <span className={`block text-xs ${muted}`}>Overtime hours</span>
              <input type="number" min="0" step="0.5" className={cellInput} value={fieldValue(row, "overtimeHours")} disabled={disabled} onChange={(event) => editRow(id, "overtimeHours", event.target.value)} aria-label={`Overtime hours for ${row.employeeName}`} />
            </label>
            <span className={`pb-1.5 ${muted}`}>×</span>
            <label className="space-y-1">
              <span className={`block text-xs ${muted}`}>Rate per hour</span>
              <input type="number" min="0" step="0.01" className={cellInput} value={fieldValue(row, "overtimeRate")} disabled={disabled} onChange={(event) => editRow(id, "overtimeRate", event.target.value)} aria-label={`Overtime rate for ${row.employeeName}`} />
            </label>
            {Number(c.overtimePay) > 0 && <span className={`pb-1.5 text-xs ${muted}`}>= {formatMoney(c.overtimePay)}</span>}
          </div>
          <fieldset className="space-y-2">
            <legend className={`text-xs font-semibold ${strong}`}>Loans &amp; other deductions</legend>
            {(row.standingDeductions || []).length === 0 && (
              <p className={`text-xs ${muted}`}>No loans on record. <Link to="/payroll/deductions" className="underline">Add loans in Loans &amp; Deductions</Link>.</p>
            )}
            {(row.standingDeductions || []).map((deduction) => {
              const skipped = (c.undeductedItems || []).find((item) => item.deductionId === deduction.id);
              const label = deductionTypeLabel(deductionTypes, deduction.typeId);
              return (
                <label key={deduction.id} className="block space-y-1">
                  <span className={`block text-xs ${muted}`}>
                    {label}{deduction.reference ? ` · ${deduction.reference}` : ""} <span className="whitespace-nowrap">({formatMoney(deduction.monthlyAmount)}/mo)</span>
                  </span>
                  <input type="number" min="0" step="0.01" className={cellInput} value={fieldValue(row, `item_${deduction.id}`)} disabled={disabled} onChange={(event) => editRow(id, `item_${deduction.id}`, event.target.value)} />
                  {skipped && <span className={`block text-xs ${isDarkMode ? "text-amber-300" : "text-amber-700"}`}>{skipped.reason} Enter an amount to take it anyway.</span>}
                </label>
              );
            })}
            <label className="block space-y-1">
              <span className={`block text-xs ${muted}`}>Other deduction (this payslip only)</span>
              <input type="number" min="0" step="0.01" className={cellInput} value={fieldValue(row, "otherDeduction")} disabled={disabled} onChange={(event) => editRow(id, "otherDeduction", event.target.value)} />
            </label>
          </fieldset>
          <label className={`flex items-center gap-2 ${strong}`}>
            <input type="checkbox" checked={autoDeductions} disabled={disabled} onChange={(event) => editRow(id, "autoGovernmentDeductions", event.target.checked)} />
            Compute government deductions and tax automatically
          </label>
          {!autoDeductions && (
            <div className="flex flex-wrap gap-3">
              {MANUAL_DEDUCTIONS.map((field) => (
                <label key={field.key} className="space-y-1">
                  <span className={`block text-xs ${muted}`}>{field.label}</span>
                  <input type="number" min="0" step="0.01" className={cellInput} value={fieldValue(row, field.key)} disabled={disabled} onChange={(event) => editRow(id, field.key, event.target.value)} aria-label={`${field.label} for ${row.employeeName}`} />
                </label>
              ))}
            </div>
          )}
          <label className="block space-y-1">
            <span className={`block text-xs ${muted}`}>Remarks (shown on the payslip)</span>
            <input type="text" maxLength={500} className={`${inputClass} w-full`} value={fieldValue(row, "remarks")} disabled={disabled} onChange={(event) => editRow(id, "remarks", event.target.value)} placeholder="e.g. 1 day LWOP on Nov 18" />
          </label>
          {edits[id] && Object.keys(edits[id]).length > 0 && (
            <button type="button" className={`text-xs font-medium underline ${muted}`} onClick={() => resetRow(id)}>Undo my changes for this employee</button>
          )}
        </div>

        <div className="space-y-2">
          <p className={`text-xs font-semibold uppercase tracking-wide ${muted}`}>Payslip preview</p>
          {c.netSalary !== undefined ? (
            <table className={`w-full ${strong}`}>
              <tbody>
                <tr><td className="py-0.5">{isJo ? `Basic (${formatMoney(c.dailyRate)} × days)` : period.monthly ? `Basic (monthly ${formatMoney(c.salaryGradeAmount)})` : `Basic (½ of ${formatMoney(c.salaryGradeAmount)})`}</td><td className="text-right tabular-nums">{formatMoney(c.basicSalary)}</td></tr>
                {Number(c.pera) > 0 && <tr><td className="py-0.5">PERA</td><td className="text-right tabular-nums">{formatMoney(c.pera)}</td></tr>}
                {Number(c.allowance) > 0 && <tr><td className="py-0.5">Other allowances</td><td className="text-right tabular-nums">{formatMoney(c.allowance)}</td></tr>}
                {Number(c.overtimePay) > 0 && <tr><td className="py-0.5">Overtime</td><td className="text-right tabular-nums">{formatMoney(c.overtimePay)}</td></tr>}
                {Number(c.gsisDeduction) > 0 && <tr><td className="py-0.5">GSIS</td><td className="text-right tabular-nums">−{formatMoney(c.gsisDeduction)}</td></tr>}
                {Number(c.sssDeduction) > 0 && <tr><td className="py-0.5">SSS</td><td className="text-right tabular-nums">−{formatMoney(c.sssDeduction)}</td></tr>}
                {Number(c.philhealthDeduction) > 0 && <tr><td className="py-0.5">PhilHealth</td><td className="text-right tabular-nums">−{formatMoney(c.philhealthDeduction)}</td></tr>}
                {Number(c.pagibigDeduction) > 0 && <tr><td className="py-0.5">Pag-IBIG</td><td className="text-right tabular-nums">−{formatMoney(c.pagibigDeduction)}</td></tr>}
                {Number(c.taxDeduction) > 0 && <tr><td className="py-0.5">Tax</td><td className="text-right tabular-nums">−{formatMoney(c.taxDeduction)}</td></tr>}
                {(c.deductionItems || []).map((item) => (
                  <tr key={item.deductionId}><td className="py-0.5">{item.label}</td><td className="text-right tabular-nums">−{formatMoney(item.amount)}</td></tr>
                ))}
                {Number(c.miscDeduction ?? c.otherDeduction) > 0 && <tr><td className="py-0.5">Other deductions</td><td className="text-right tabular-nums">−{formatMoney(c.miscDeduction ?? c.otherDeduction)}</td></tr>}
                <tr className={`border-t font-semibold ${rule}`}><td className="pt-1">Net pay</td><td className="pt-1 text-right tabular-nums">{formatMoney(c.netSalary)}</td></tr>
              </tbody>
            </table>
          ) : (
            <p className={isDarkMode ? "text-red-300" : "text-red-700"}>{row.error || "Cannot compute this payslip."}</p>
          )}
          {(c.undeductedItems || []).length > 0 && (
            <div className={`rounded-lg border p-2 text-xs ${isDarkMode ? "border-amber-500/30 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
              <p className="font-semibold">Undeducted obligations (printed on the payslip)</p>
              <ul className="mt-1 space-y-0.5">
                {c.undeductedItems.map((item) => <li key={item.deductionId}>{item.label}: {formatMoney(item.amount)}</li>)}
              </ul>
            </div>
          )}
          {row.salaryGradeInfo?.label && <p className={`text-xs ${muted}`}>Assigned salary grade: {row.salaryGradeInfo.label}</p>}
        </div>
      </div>
    );
  };

  const renderModal = () => {
    if (!confirm && !viewRecord) return null;
    const close = () => { setConfirm(null); setViewRecord(null); };
    return (
      <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 sm:items-center">
        <div role="dialog" aria-modal="true" aria-label={viewRecord ? "Payslip" : confirm.title} className={`relative w-full ${viewRecord ? "max-w-4xl" : "max-w-lg"} rounded-2xl border p-5 shadow-2xl ${isDarkMode ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-white"}`}>
          <button type="button" onClick={close} className={`payslip-no-print absolute right-3 top-3 rounded-lg p-1.5 ${muted} hover:bg-slate-500/10`} aria-label="Close"><X className="h-5 w-5" /></button>
          {viewRecord ? (
            <div className="pt-6">
              <PayslipView payslips={viewCompanion ? [viewRecord, viewCompanion] : [viewRecord]} isDarkMode={isDarkMode} />
            </div>
          ) : (
            <>
              <h2 className={`pr-8 text-lg font-semibold ${strong}`}>{confirm.title}</h2>
              <div className={`mt-2 space-y-2 text-sm ${muted}`}>{confirm.body}</div>
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <button type="button" className={secondaryButton} onClick={close}>Cancel</button>
                <button type="button" className={confirm.danger ? dangerButton : primaryButton} onClick={confirm.onConfirm}>{confirm.confirmLabel}</button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <AppShell
      isDarkMode={isDarkMode}
      onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      title="Payroll"
      subtitle="Prepare payslips for everyone at once, review and adjust them, then release them to employees."
      icon={Layers}
      overlay={renderModal()}
    >
      <div className="space-y-5 p-5 md:p-6">
        <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Progress">
          {STEPS.map((label, index) => (
            <li key={label} className="flex items-center gap-2">
              <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                index < step ? "bg-emerald-600 text-white" : index === step ? "bg-emerald-600 text-white ring-4 ring-emerald-600/20" : isDarkMode ? "bg-slate-700 text-slate-300" : "bg-slate-200 text-slate-600"
              }`}>{index < step ? "✓" : index + 1}</span>
              <span className={index === step ? `font-semibold ${strong}` : muted}>{label}</span>
              {index < STEPS.length - 1 && <span className={`mx-1 h-px w-6 ${isDarkMode ? "bg-slate-700" : "bg-slate-300"}`} aria-hidden="true"></span>}
            </li>
          ))}
        </ol>

        <section className={`${card} p-4`} aria-label="Pay period">
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1">
              <span className={`block text-xs font-medium ${muted}`}>Month</span>
              <select className={inputClass} value={periodInput.month} onChange={(event) => setPeriodInput((current) => ({ ...current, month: Number(event.target.value) }))}>
                {MONTH_OPTIONS.map((month) => <option key={month.value} value={month.value}>{month.label}</option>)}
              </select>
            </label>
            <label className="space-y-1">
              <span className={`block text-xs font-medium ${muted}`}>Year</span>
              <input type="number" min="2000" max="2100" className={`${inputClass} w-24`} value={periodInput.year} onChange={(event) => setPeriodInput((current) => ({ ...current, year: Number(event.target.value) || current.year }))} />
            </label>
            <fieldset className="space-y-1">
              <legend className={`block text-xs font-medium ${muted}`}>Pay period</legend>
              <div className={`inline-flex overflow-hidden rounded-lg border ${isDarkMode ? "border-slate-600" : "border-slate-300"}`}>
                {[0, 1, 2].map((half) => {
                  const option = payPeriod(periodInput.year, periodInput.month, half);
                  const active = periodInput.half === half;
                  return (
                    <button
                      key={half}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setPeriodInput((current) => ({ ...current, half }))}
                      className={`px-3 py-2 text-sm font-medium transition-colors ${active ? "bg-emerald-600 text-white" : isDarkMode ? "text-slate-200 hover:bg-slate-700" : "text-slate-700 hover:bg-slate-100"}`}
                    >
                      {half === 0 ? "Whole month" : half === 1 ? "1st half" : "2nd half"} · {Number(option.start.slice(8))}–{Number(option.end.slice(8))}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <label className="space-y-1">
              <span className={`block text-xs font-medium ${muted}`}>Office</span>
              {lockedOffice ? (
                <span className={`${inputClass} inline-block`} title="HR prepares payroll for their own office">{formatDepartmentLabel(lockedOffice)}</span>
              ) : (
                <select className={inputClass} value={office} onChange={(event) => setOffice(event.target.value)}>
                  <option value="all">All offices</option>
                  {DEPARTMENTS.map((department) => <option key={department.value} value={department.value}>{department.label}</option>)}
                </select>
              )}
            </label>
            {tab === "prepare" && (
              <label className="space-y-1">
                <span className={`block text-xs font-medium ${muted}`}>Category</span>
                <select className={inputClass} value={category} onChange={(event) => setCategory(event.target.value)}>
                  <option value="all">All categories</option>
                  <option value="regular">Regular</option>
                  <option value="cos">COS</option>
                  <option value="job_order">Job Order</option>
                </select>
              </label>
            )}
            <div className="ml-auto flex gap-2">
              {tab === "prepare" ? (
                <button type="button" className={primaryButton} onClick={loadBatch} disabled={busy === "loading"}>
                  {busy === "loading" ? <Loader className="h-4 w-4 animate-spin" /> : batch ? <RefreshCw className="h-4 w-4" /> : <Layers className="h-4 w-4" />}
                  {batch ? "Reload employees" : "Load employees"}
                </button>
              ) : (
                <button type="button" className={secondaryButton} onClick={loadRecords} disabled={busy === "records"}>
                  {busy === "records" ? <Loader className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  Refresh
                </button>
              )}
            </div>
          </div>
          <p className={`mt-3 text-xs ${muted}`}>
            <span className={`font-semibold ${strong}`}>{period.label}</span> · {period.monthly
              ? "Monthly payroll: regular and COS staff get their full monthly rate less unpaid absences, with the month's contributions and tax deducted once;"
              : "Semi-monthly: regular and COS staff get half of their monthly rate; contributions and tax are split evenly between the two halves;"} {peraHint} Job order pay is the daily rate × days worked.
          </p>
        </section>

        <div className={`inline-flex rounded-lg border p-1 ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-white"}`} role="tablist">
          {[{ id: "prepare", label: "Prepare payroll" }, { id: "saved", label: "Saved payslips & release" }].map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => { setTab(item.id); setError(""); }}
              className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${tab === item.id ? "bg-emerald-600 text-white" : isDarkMode ? "text-slate-300 hover:bg-slate-800" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {error && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${toneClass("red")}`} role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}
        {notice && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${toneClass(notice.tone)}`} role="status">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1">
              <p className="font-semibold">{notice.title}</p>
              {notice.lines.map((line) => <p key={line}>{line}</p>)}
            </div>
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss"><X className="h-4 w-4" /></button>
          </div>
        )}

        {tab === "prepare" && !batch && busy !== "loading" && (
          <div className={`${card} px-6 py-10 text-center`}>
            <Layers className={`mx-auto h-10 w-10 ${muted}`} />
            <p className={`mt-2 font-semibold ${strong}`}>Choose a pay period and load employees</p>
            <p className={`mx-auto mt-1 max-w-xl text-sm ${muted}`}>
              Each employee&apos;s payslip is suggested from their Salary Grade, attendance, leave and last payslip. You can change any of it before anything is saved, and employees only see their payslip after you release it.
            </p>
          </div>
        )}

        {tab === "prepare" && batch && (
          <>
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label="Batch totals">
              {[
                { label: "Payslips to create", value: `${includedRows.length} of ${rows.length}` },
                { label: "Gross pay", value: formatMoney(totals.gross) },
                { label: "Deductions", value: formatMoney(totals.deductions) },
                { label: "Net pay", value: formatMoney(totals.net), accent: true },
                { label: "Government share", value: formatMoney(totals.employer) }
              ].map((item) => (
                <div key={item.label} className={`${card} px-4 py-3`}>
                  <p className={`text-xs ${muted}`}>{item.label}</p>
                  <p className={`mt-1 text-lg font-bold tabular-nums ${item.accent ? (isDarkMode ? "text-emerald-300" : "text-emerald-700") : strong}`}>{item.value}</p>
                </div>
              ))}
            </section>

            <section className={card} aria-label="Review payslips">
              <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 ${rule}`}>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter rows">
                  {ROW_FILTERS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={rowFilter === item.id}
                      onClick={() => setRowFilter(item.id)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${rowFilter === item.id ? "bg-emerald-600 text-white" : isDarkMode ? "bg-slate-800 text-slate-300 hover:bg-slate-700" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                    >
                      {item.label} ({counts[item.id]})
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className={primaryButton}
                  disabled={!includedRows.length || busy === "creating" || recalculating.size > 0}
                  onClick={() => setConfirm({
                    title: `Create ${includedRows.length} draft payslip${includedRows.length === 1 ? "" : "s"}?`,
                    body: (
                      <>
                        <p>Pay period <strong className={strong}>{period.label}</strong>{campusParam ? ` · ${formatDepartmentLabel(campusParam)}` : " · all offices"}.</p>
                        <p>Total net pay <strong className={strong}>{formatMoney(totals.net)}</strong>. Payslips are saved as drafts and are not visible to employees until you release them.</p>
                      </>
                    ),
                    confirmLabel: "Create drafts",
                    onConfirm: createDrafts
                  })}
                >
                  {busy === "creating" ? <Loader className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  Create {includedRows.length} draft payslip{includedRows.length === 1 ? "" : "s"}
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[58rem] text-sm">
                  <thead>
                    <tr className={`border-b text-left text-xs uppercase tracking-wide ${muted} ${rule}`}>
                      <th className="w-8 px-2 py-2"><input type="checkbox" aria-label="Include all shown" checked={allVisibleIncluded} onChange={toggleAllVisible} disabled={!selectableVisible.length} /></th>
                      <th className="min-w-[12rem] px-2 py-2">Employee</th>
                      <th className="whitespace-nowrap px-2 py-2 text-right">Days</th>
                      <th className="px-2 py-2 text-right">Basic</th>
                      <th className="px-2 py-2 text-right">PERA</th>
                      <th className="px-2 py-2 text-right" title="Subsistence, laundry and other allowances">Allowance</th>
                      <th className="px-2 py-2 text-right">Gov&apos;t + tax</th>
                      <th className="px-2 py-2 text-right" title="Loans and other deductions (details under each employee)">Loans &amp; other</th>
                      <th className="px-2 py-2 text-right">Net pay</th>
                      <th className="px-2 py-2">Status</th>
                      <th className="w-8 px-2 py-2"><span className="sr-only">Details</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.length === 0 && (
                      <tr><td colSpan={11} className={`px-4 py-8 text-center ${muted}`}>No employees match this filter.</td></tr>
                    )}
                    {visibleRows.map((row) => {
                      const id = row.employeeBiometricId;
                      const c = row.computation || {};
                      const included = row.canCreate && !excluded.has(id);
                      const editable = row.canCreate || row.flags.some((flag) => flag.code === "invalid_edit" || flag.code === "error");
                      const isOpen = expanded.has(id);
                      const isJo = row.employeeCategory === "job_order";
                      return (
                        <Fragment key={id}>
                          <tr className={`border-b align-top ${rule} ${!included ? "opacity-60" : ""}`}>
                            <td className="px-2 py-3"><input type="checkbox" aria-label={`Include ${row.employeeName}`} checked={included} disabled={!row.canCreate} onChange={() => toggleInclude(id)} /></td>
                            <td className="px-2 py-3">
                              <p className={`font-medium ${strong}`}>{row.employeeName}</p>
                              <p className={`text-xs ${muted}`}>{id} · {CATEGORY_LABELS[row.employeeCategory]} · {formatDepartmentLabel(row.campus)}</p>
                            </td>
                            <td className={`whitespace-nowrap px-2 py-3 text-right tabular-nums ${strong}`}>
                              {isJo ? `${fieldValue(row, "paidDays")} paid` : `${row.attendance.presentDays}/${row.attendance.workingDays}`}
                              {!isJo && Number(fieldValue(row, "deductedDays")) > 0 && <p className={`text-xs ${isDarkMode ? "text-amber-300" : "text-amber-700"}`}>−{fieldValue(row, "deductedDays")} day(s)</p>}
                            </td>
                            <td className={`px-2 py-3 text-right tabular-nums ${strong}`}>{c.basicSalary !== undefined ? formatMoney(c.basicSalary) : "—"}</td>
                            <td className="px-2 py-3 text-right">
                              <input type="number" min="0" step="0.01" className={cellInput} value={fieldValue(row, "pera")} disabled={!editable} onChange={(event) => editRow(id, "pera", event.target.value)} aria-label={`PERA for ${row.employeeName}`} />
                            </td>
                            <td className="px-2 py-3 text-right">
                              <input type="number" min="0" step="0.01" className={cellInput} value={fieldValue(row, "allowance")} disabled={!editable} onChange={(event) => editRow(id, "allowance", event.target.value)} aria-label={`Allowance for ${row.employeeName}`} />
                            </td>
                            <td className={`px-2 py-3 text-right tabular-nums ${strong}`}>{c.netSalary !== undefined ? formatMoney(governmentTotal(c) + Number(c.taxDeduction || 0)) : "—"}</td>
                            <td className={`px-2 py-3 text-right tabular-nums ${strong}`}>
                              {c.netSalary !== undefined ? formatMoney(c.otherDeduction) : "—"}
                              {(c.deductionItems?.length > 0 || c.undeductedItems?.length > 0) && (
                                <button type="button" onClick={() => toggleExpanded(id)} className={`block w-full text-right text-xs underline ${c.undeductedItems?.length ? (isDarkMode ? "text-amber-300" : "text-amber-700") : muted}`}>
                                  {c.deductionItems?.length || 0} loan{c.deductionItems?.length === 1 ? "" : "s"}{c.undeductedItems?.length ? ` · ${c.undeductedItems.length} not taken` : ""}
                                </button>
                              )}
                            </td>
                            <td className={`px-2 py-3 text-right font-semibold tabular-nums ${strong}`}>
                              {recalculating.has(id) ? <Loader className="ml-auto h-4 w-4 animate-spin" aria-label="Recalculating" /> : c.netSalary !== undefined ? formatMoney(c.netSalary) : "—"}
                            </td>
                            <td className="px-2 py-3">{renderFlags(row)}</td>
                            <td className="px-2 py-3">
                              <button type="button" onClick={() => toggleExpanded(id)} aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "Show"} details for ${row.employeeName}`} className={`rounded-md p-1 ${muted} hover:bg-slate-500/10`}>
                                {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                              </button>
                            </td>
                          </tr>
                          {isOpen && (
                            <tr className={`border-b ${rule}`}><td colSpan={11} className="p-0">{renderDetail(row)}</td></tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {tab === "saved" && (
          <section className={card} aria-label="Saved payslips">
            <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 ${rule}`}>
              <p className={`text-sm ${muted}`}>
                {records === null ? "Loading…" : `${records.length} payslip${records.length === 1 ? "" : "s"} for ${period.label} · ${draftRecords.length} draft, ${records.length - draftRecords.length} released`}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={dangerButton}
                  disabled={!selectedDrafts.length || Boolean(busy)}
                  onClick={() => setConfirm({
                    title: `Discard ${selectedDrafts.length} draft payslip${selectedDrafts.length === 1 ? "" : "s"}?`,
                    body: <p>The drafts are deleted and can be prepared again. Released payslips are never discarded.</p>,
                    confirmLabel: "Discard drafts",
                    danger: true,
                    onConfirm: discardSelected
                  })}
                >
                  <Trash2 className="h-4 w-4" />
                  Discard
                </button>
                <button
                  type="button"
                  className={primaryButton}
                  disabled={!selectedDrafts.length || Boolean(busy)}
                  onClick={() => setConfirm({
                    title: `Release ${selectedDrafts.length} payslip${selectedDrafts.length === 1 ? "" : "s"} to employees?`,
                    body: (
                      <>
                        <p>Each employee will see their payslip under <strong className={strong}>My Payslips</strong> and get a notification. Total net pay {formatMoney(selectedDrafts.reduce((sum, record) => sum + Number(record.netSalary || 0), 0))}.</p>
                        <p>Released payslips can no longer be discarded here.</p>
                      </>
                    ),
                    confirmLabel: "Release payslips",
                    onConfirm: releaseSelected
                  })}
                >
                  {busy === "releasing" ? <Loader className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  Release {selectedDrafts.length || ""} to employees
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[48rem] text-sm">
                <thead>
                  <tr className={`border-b text-left text-xs uppercase tracking-wide ${muted} ${rule}`}>
                    <th className="w-8 px-2 py-2"><input type="checkbox" aria-label="Select all drafts" checked={allDraftsSelected} onChange={toggleAllDrafts} disabled={!draftRecords.length} /></th>
                    <th className="px-2 py-2">Employee</th>
                    <th className="px-2 py-2 text-right">Gross</th>
                    <th className="px-2 py-2 text-right">Deductions</th>
                    <th className="px-2 py-2 text-right">Net pay</th>
                    <th className="px-2 py-2">Status</th>
                    <th className="px-2 py-2"><span className="sr-only">View</span></th>
                  </tr>
                </thead>
                <tbody>
                  {records !== null && records.length === 0 && (
                    <tr><td colSpan={7} className={`px-4 py-8 text-center ${muted}`}>No payslips saved for this period yet. Prepare them in the Prepare payroll tab.</td></tr>
                  )}
                  {(records || []).map((record) => {
                    const released = record.payslipStatus === "released";
                    return (
                      <tr key={record.id} className={`border-b ${rule}`}>
                        <td className="px-2 py-3"><input type="checkbox" aria-label={`Select ${record.employeeName}`} checked={selectedRecords.has(record.id)} disabled={released} onChange={() => toggleRecord(record.id)} /></td>
                        <td className="px-2 py-3">
                          <p className={`font-medium ${strong}`}>{record.employeeName}</p>
                          <p className={`text-xs ${muted}`}>{record.employeeBiometricId} · {CATEGORY_LABELS[record.employeeCategory]} · {formatDepartmentLabel(record.campus)}{record.payFrequency === "semi_monthly" ? ` · ${formatPeriod(record.payPeriodStart, record.payPeriodEnd)}` : " · monthly"}</p>
                        </td>
                        <td className={`px-2 py-3 text-right tabular-nums ${strong}`}>{formatMoney(Number(record.grossSalary || 0) + Number(record.overtimePay || 0))}</td>
                        <td className={`px-2 py-3 text-right tabular-nums ${strong}`}>{formatMoney(record.totalDeduction)}</td>
                        <td className={`px-2 py-3 text-right font-semibold tabular-nums ${strong}`}>{formatMoney(record.netSalary)}</td>
                        <td className="px-2 py-3">
                          {released
                            ? <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${pill("emerald")}`}><Send className="h-3 w-3" />Released {record.releasedAt ? new Date(record.releasedAt).toLocaleDateString() : ""}</span>
                            : <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${pill("amber")}`}>Draft</span>}
                        </td>
                        <td className="px-2 py-3 text-right">
                          <button type="button" className={`inline-flex items-center gap-1 text-sm font-medium ${isDarkMode ? "text-emerald-300" : "text-emerald-700"}`} onClick={() => setViewRecord(record)}>
                            <Eye className="h-4 w-4" /> View
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </AppShell>
  );
}
