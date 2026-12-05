import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Loader,
  MinusCircle,
  Upload,
  UserPlus,
  Users,
  XCircle
} from "lucide-react";
import AppShell from "../components/AppShell";
import AddEmployeeModal from "../components/AddEmployeeModal";
import { getAuthUserFromToken } from "../utils/authSession";
import {
  categoryLabel,
  downloadCreatedAccounts,
  downloadCsv,
  downloadImportTemplate,
  fetchEmployeeFormOptions,
  importEmployeeRows,
  officeLabel,
  readEmployeeFile
} from "../utils/employeeAccounts";

const STEPS = ["Choose file", "Review", "Done"];

const COLUMN_GUIDE = [
  { name: "Employee ID", required: true, note: "The ID used on the biometric device" },
  { name: "Full Name", required: true, note: "Or separate First Name / Middle Name / Last Name columns" },
  { name: "Office", required: true, note: "e.g. MPDO, Mayor's Office, HRMO" },
  { name: "Category", required: true, note: "Regular, COS or Job Order" },
  { name: "Email", required: false, note: "Login username. Blank = firstname.lastname@ your domain" },
  { name: "Position", required: false, note: "" },
  { name: "Contact Number", required: false, note: "" },
  { name: "Salary Grade / Step", required: false, note: "Regular and COS only; step defaults to 1" },
  { name: "Role", required: false, note: "Staff (default), HR, Accounting, Admin" }
];

const STATUS_META = {
  ready: { label: "Ready", icon: CheckCircle2, tone: "emerald" },
  created: { label: "Added", icon: CheckCircle2, tone: "emerald" },
  skipped: { label: "Skipped", icon: MinusCircle, tone: "slate" },
  error: { label: "Needs fixing", icon: XCircle, tone: "red" }
};

/**
 * Batch upload: read a CSV/Excel file in the browser, preview what will
 * happen (dry run), then create the employees and their login accounts.
 * Existing employees (same employee ID or email) are skipped, never changed.
 */
export default function EmployeeImport() {
  const API = import.meta.env.VITE_API_URL;
  const authUser = getAuthUserFromToken();
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");
    if (savedTheme) return savedTheme === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [options, setOptions] = useState(null);
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState([]);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState("all");
  const [showPasswords, setShowPasswords] = useState(false);
  const [showAddEmployee, setShowAddEmployee] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  useEffect(() => {
    fetchEmployeeFormOptions(API).then(setOptions).catch(() => setOptions({ lockedOffice: null, roles: ["staff"] }));
  }, [API]);

  const step = result ? 2 : preview ? 1 : 0;

  const reset = () => {
    setFile(null);
    setRows([]);
    setPreview(null);
    setResult(null);
    setError("");
    setFilter("all");
    setShowPasswords(false);
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleFile = async (selected) => {
    if (!selected) return;
    reset();
    setFile(selected);
    setBusy("reading");

    try {
      const parsed = await readEmployeeFile(selected);
      setRows(parsed.rows);
      const plan = await importEmployeeRows(API, parsed.rows, { dryRun: true });
      setPreview(plan);
      setFilter(plan.summary.errors > 0 ? "error" : "all");
    } catch (err) {
      setError(err.message || "Could not read this file.");
      setFile(null);
    } finally {
      setBusy("");
    }
  };

  const commit = async () => {
    setBusy("importing");
    setError("");
    try {
      const outcome = await importEmployeeRows(API, rows, { dryRun: false });
      setResult(outcome);
      setFilter("all");
      if (outcome.created?.length) {
        downloadCreatedAccounts(outcome.created, `new-employee-accounts-${new Date().toISOString().slice(0, 10)}.csv`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  };

  const tableRows = useMemo(() => {
    const source = result?.rows || preview?.rows || [];
    return filter === "all" ? source : source.filter((row) => row.status === filter || (filter === "ready" && row.status === "created"));
  }, [preview, result, filter]);

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const card = `rounded-xl border ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-white"}`;
  const secondaryButton = `inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors disabled:opacity-60 ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`;
  const primaryButton = "inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60";
  const toneClass = (tone) => ({
    emerald: isDarkMode ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-700",
    slate: isDarkMode ? "bg-slate-600/40 text-slate-200" : "bg-slate-100 text-slate-600",
    red: isDarkMode ? "bg-red-500/15 text-red-300" : "bg-red-50 text-red-700",
    amber: isDarkMode ? "bg-amber-500/15 text-amber-300" : "bg-amber-50 text-amber-700"
  })[tone];

  const summary = result?.summary || preview?.summary;
  const readyCount = summary?.ready ?? 0;
  const summaryCards = summary ? [
    { key: "ready", label: result ? "Added" : "Ready to add", value: result ? summary.created : summary.ready, icon: CheckCircle2, tone: "emerald" },
    { key: "skipped", label: "Skipped (already exist)", value: summary.skipped, icon: MinusCircle, tone: "slate" },
    { key: "error", label: "Need fixing", value: summary.errors, icon: XCircle, tone: "red" }
  ] : [];

  const downloadProblemRows = () => {
    const problems = (result?.rows || preview?.rows || []).filter((row) => row.status === "error" || row.status === "skipped");
    downloadCsv([
      ["Row", "Status", "Reason", "Employee ID", "Full Name", "Email", "Office", "Category"],
      ...problems.map((row) => [row.rowNumber, STATUS_META[row.status].label, row.reason, row.biometricId, row.name, row.email, row.office, row.category])
    ], "employee-upload-issues.csv");
  };

  return (
    <AppShell
      isDarkMode={isDarkMode}
      onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      title="Batch Upload"
      subtitle="Add many employees at once. Each one gets a login account automatically."
      icon={Upload}
      headerActions={(
        <button type="button" onClick={() => setShowAddEmployee(true)} className={`${secondaryButton} px-3`}>
          <UserPlus className="h-4 w-4" />
          <span className="hidden sm:inline">Add one employee</span>
        </button>
      )}
      overlay={showAddEmployee ? <AddEmployeeModal API={API} isDarkMode={isDarkMode} onClose={() => setShowAddEmployee(false)} /> : null}
    >
      <div className="space-y-5 p-5 md:p-6">
        <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Progress">
          {STEPS.map((label, index) => (
            <li key={label} className="flex items-center gap-2">
              <span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                index < step ? "bg-emerald-600 text-white" : index === step ? "bg-emerald-600 text-white ring-4 ring-emerald-600/20" : isDarkMode ? "bg-slate-700 text-slate-300" : "bg-slate-200 text-slate-600"
              }`}>{index < step ? "✓" : index + 1}</span>
              <span className={index === step ? `font-semibold ${strong}` : muted}>{label}</span>
              {index < STEPS.length - 1 && <span className={`mx-1 h-px w-8 ${isDarkMode ? "bg-slate-700" : "bg-slate-300"}`} aria-hidden="true"></span>}
            </li>
          ))}
        </ol>

        {error && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`} role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        {step === 0 && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="space-y-4">
              <label
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  handleFile(event.dataTransfer.files?.[0]);
                }}
                className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors ${
                  dragging
                    ? "border-emerald-500 bg-emerald-500/10"
                    : isDarkMode ? "border-slate-600 bg-slate-900/40 hover:border-emerald-500" : "border-slate-300 bg-slate-50 hover:border-emerald-500 hover:bg-emerald-50/40"
                }`}
              >
                <span className={`inline-flex h-14 w-14 items-center justify-center rounded-2xl ${toneClass("emerald")}`}>
                  {busy === "reading" ? <Loader className="h-7 w-7 animate-spin" /> : <FileSpreadsheet className="h-7 w-7" />}
                </span>
                <span className={`text-base font-semibold ${strong}`}>
                  {busy === "reading" ? `Checking ${file?.name || "file"}…` : "Drop your CSV or Excel file here"}
                </span>
                <span className={`text-sm ${muted}`}>or <span className="font-semibold text-emerald-600 underline-offset-2 hover:underline">browse</span> · .csv or .xlsx · up to 500 employees</span>
                <input
                  ref={inputRef}
                  type="file"
                  className="sr-only"
                  accept=".csv,.xlsx,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  disabled={Boolean(busy)}
                  onChange={(event) => handleFile(event.target.files?.[0])}
                />
              </label>
              <p className={`text-sm ${muted}`}>
                Nothing is saved yet. You will see every row first: who will be added, who already exists (skipped) and which rows need fixing.
              </p>
            </div>

            <aside className={`${card} space-y-4 p-4`}>
              <div>
                <p className={`text-sm font-semibold ${strong}`}>1. Start from the template</p>
                <p className={`mt-1 text-xs ${muted}`}>Open it in Excel or Google Sheets, replace the sample rows, and save as CSV or .xlsx.</p>
                <button type="button" onClick={() => downloadImportTemplate({ lockedOffice: options?.lockedOffice, emailDomain: options?.emailDomain })} className={`${primaryButton} mt-3 w-full`}>
                  <Download className="h-4 w-4" />
                  Download template
                </button>
              </div>
              <div>
                <p className={`text-sm font-semibold ${strong}`}>2. Columns</p>
                <ul className="mt-2 space-y-1.5">
                  {COLUMN_GUIDE.map((column) => (
                    <li key={column.name} className="text-xs">
                      <span className={`font-medium ${strong}`}>{column.name}</span>
                      {column.required ? <span className="ml-1 text-red-500">required</span> : <span className={`ml-1 ${muted}`}>optional</span>}
                      {column.note && <span className={`block ${muted}`}>{column.note}</span>}
                    </li>
                  ))}
                </ul>
                <p className={`mt-2 text-xs ${muted}`}>Column names are flexible: “EMPNO”, “Biometric ID” and “Employee No.” all work.</p>
              </div>
              {options?.lockedOffice && (
                <p className={`rounded-lg px-3 py-2 text-xs ${toneClass("amber")}`}>
                  As HR you can add Staff accounts to <strong>{officeLabel(options.lockedOffice)}</strong> only. Office may be left blank.
                </p>
              )}
            </aside>
          </div>
        )}

        {step > 0 && summary && (
          <>
            <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-slate-50"}`}>
              <p className={`flex items-center gap-2 text-sm ${strong}`}>
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                <span className="font-medium">{file?.name}</span>
                <span className={muted}>· {summary.total} row{summary.total === 1 ? "" : "s"}</span>
              </p>
              <button type="button" onClick={reset} className="text-sm font-medium text-emerald-600 hover:underline" disabled={Boolean(busy)}>
                {result ? "Upload another file" : "Choose a different file"}
              </button>
            </div>

            <section className="grid gap-3 sm:grid-cols-3">
              {summaryCards.map((item) => {
                const Icon = item.icon;
                const active = filter === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setFilter(active ? "all" : item.key)}
                    aria-pressed={active}
                    className={`flex items-center gap-3 rounded-xl border p-4 text-left transition-colors ${active ? "border-emerald-500 ring-2 ring-emerald-500/30" : isDarkMode ? "border-slate-700 hover:border-slate-500" : "border-slate-200 hover:border-slate-300"} ${isDarkMode ? "bg-slate-900/40" : "bg-white"}`}
                  >
                    <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${toneClass(item.tone)}`}><Icon className="h-5 w-5" /></span>
                    <span>
                      <span className={`block text-xs ${muted}`}>{item.label}</span>
                      <span className={`block text-2xl font-bold ${strong}`}>{item.value}</span>
                    </span>
                  </button>
                );
              })}
            </section>

            {result && (
              <div className={`rounded-xl border p-4 ${result.created.length ? (isDarkMode ? "border-emerald-500/30 bg-emerald-500/10" : "border-emerald-200 bg-emerald-50") : (isDarkMode ? "border-slate-700" : "border-slate-200")}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className={`flex items-center gap-2 font-semibold ${strong}`}>
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                      {result.message}
                    </p>
                    {result.created.length > 0 && (
                      <p className={`mt-1 text-sm ${isDarkMode ? "text-emerald-100" : "text-emerald-900"}`}>
                        Their logins and temporary passwords were downloaded as a CSV. Share each one privately; the passwords are not shown again after you leave this page.
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {result.created.length > 0 && (
                      <>
                        <button type="button" onClick={() => setShowPasswords((value) => !value)} className={secondaryButton}>
                          {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          {showPasswords ? "Hide passwords" : "Show passwords"}
                        </button>
                        <button type="button" onClick={() => downloadCreatedAccounts(result.created)} className={primaryButton}>
                          <Download className="h-4 w-4" />
                          Download accounts again
                        </button>
                      </>
                    )}
                    <Link to="/employees" className={secondaryButton}>
                      <Users className="h-4 w-4" />
                      Open directory
                    </Link>
                  </div>
                </div>
              </div>
            )}

            {!result && (
              <div className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-white"}`}>
                <p className={`text-sm ${muted}`}>
                  {readyCount > 0
                    ? <>Only the <strong className={strong}>{readyCount}</strong> ready row{readyCount === 1 ? "" : "s"} will be added. Skipped and unfixed rows are left out; fix them in the file and upload it again later (anyone already added will be skipped).</>
                    : "No rows can be added yet. Fix the rows below in your file and upload it again."}
                </p>
                <div className="flex gap-2">
                  <button type="button" onClick={reset} className={secondaryButton} disabled={Boolean(busy)}>
                    <ArrowLeft className="h-4 w-4" />
                    Back
                  </button>
                  <button type="button" onClick={commit} className={primaryButton} disabled={readyCount === 0 || Boolean(busy)}>
                    {busy === "importing" ? <Loader className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                    {busy === "importing" ? "Adding employees…" : `Add ${readyCount} employee${readyCount === 1 ? "" : "s"}`}
                  </button>
                </div>
              </div>
            )}

            <section className={card}>
              <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
                <p className={`text-sm font-semibold ${strong}`}>
                  {filter === "all" ? "All rows" : `${summaryCards.find((item) => item.key === filter)?.label}`} <span className={`font-normal ${muted}`}>({tableRows.length})</span>
                </p>
                <div className="flex items-center gap-3">
                  {filter !== "all" && <button type="button" onClick={() => setFilter("all")} className="text-xs font-medium text-emerald-600 hover:underline">Show all rows</button>}
                  {(summary.skipped > 0 || summary.errors > 0) && (
                    <button type="button" onClick={downloadProblemRows} className={`inline-flex items-center gap-1 text-xs font-medium ${muted} hover:underline`}>
                      <Download className="h-3.5 w-3.5" />
                      Download issues
                    </button>
                  )}
                </div>
              </div>
              <div className="max-h-[60vh] overflow-auto">
                <table className="w-full min-w-[820px] border-collapse text-sm">
                  <thead className={`sticky top-0 z-10 ${isDarkMode ? "bg-slate-900 text-slate-300" : "bg-slate-50 text-slate-600"}`}>
                    <tr>
                      <th className="px-3 py-2 text-left font-semibold">Row</th>
                      <th className="px-3 py-2 text-left font-semibold">Status</th>
                      <th className="px-3 py-2 text-left font-semibold">Employee</th>
                      <th className="whitespace-nowrap px-3 py-2 text-left font-semibold">Employee ID</th>
                      <th className="px-3 py-2 text-left font-semibold">Office</th>
                      <th className="px-3 py-2 text-left font-semibold">Category</th>
                      <th className="min-w-[15rem] px-3 py-2 text-left font-semibold">{result && showPasswords ? "Temporary password" : "Notes"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.map((row) => {
                      const meta = STATUS_META[row.status];
                      const Icon = meta.icon;
                      const createdAccount = result?.created.find((item) => item.rowNumber === row.rowNumber);
                      return (
                        <tr key={row.rowNumber} className={`border-t align-top ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
                          <td className={`px-3 py-2 tabular-nums ${muted}`}>{row.rowNumber}</td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${toneClass(meta.tone)}`}>
                              <Icon className="h-3.5 w-3.5" />
                              {meta.label}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <p className={`font-medium ${strong}`}>{row.name || <span className={muted}>—</span>}</p>
                            <p className={`text-xs ${muted} [overflow-wrap:anywhere]`}>{row.email || "—"}</p>
                          </td>
                          <td className={`px-3 py-2 font-mono ${strong}`}>{row.biometricId || <span className={muted}>—</span>}</td>
                          <td className={`px-3 py-2 ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>{officeLabel(row.office) || "—"}</td>
                          <td className={`px-3 py-2 ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>
                            {categoryLabel(row.category) || "—"}
                            {row.salaryGrade ? <span className={`block text-xs ${muted}`}>SG-{row.salaryGrade} Step {row.salaryStep}</span> : null}
                          </td>
                          <td className="px-3 py-2 text-xs [overflow-wrap:anywhere]">
                            {result && showPasswords && createdAccount ? (
                              <span className={`font-mono text-sm ${strong}`}>{createdAccount.temporaryPassword}</span>
                            ) : (
                              <>
                                {row.reason && <p className={row.status === "error" ? (isDarkMode ? "text-red-300" : "text-red-600") : muted}>{row.reason}</p>}
                                {row.warnings?.map((warning) => (
                                  <p key={warning} className={`flex items-start gap-1 ${isDarkMode ? "text-amber-300" : "text-amber-700"}`}>
                                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                                    {warning}
                                  </p>
                                ))}
                                {!row.reason && !row.warnings?.length && <span className={muted}>{row.role && row.role !== "staff" ? `Role: ${row.role}` : "—"}</span>}
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {tableRows.length === 0 && (
                      <tr><td colSpan={7} className={`px-3 py-8 text-center ${muted}`}>No rows in this group.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
            {authUser?.role === "hr" && <p className={`text-xs ${muted}`}>Employees outside your office are rejected automatically.</p>}
          </>
        )}
      </div>
    </AppShell>
  );
}
