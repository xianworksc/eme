import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, Banknote, CheckCircle2, Loader2, RefreshCw, Save, Search } from "lucide-react";
import DataTable from "datatables.net-react";
import DT from "datatables.net-dt";
import "datatables.net-buttons-dt";
import "datatables.net-buttons/js/buttons.html5.mjs";
import "datatables.net-buttons/js/buttons.print.mjs";
import JSZip from "jszip";
import "datatables.net-dt/css/dataTables.dataTables.css";
import "datatables.net-buttons-dt/css/buttons.dataTables.css";
import PageSkeleton from "../components/PageSkeleton";
import AppShell from "../components/AppShell";
import { getAuthToken, getAuthUserFromToken } from "../utils/authSession";
import { getNetworkBasedSkeletonDelay, wait } from "../utils/networkSkeleton";
import {
  SALARY_GRADE_COUNT,
  fetchSalarySchedule,
  formatEffectiveDate,
  formatPeso,
  formatTrancheYear,
  saveSalaryScheduleSettings,
  stepCountForGrade
} from "../utils/salaryGrades";

window.JSZip = JSZip;
// `use` here registers the DataTables library; it is not a React hook.
// eslint-disable-next-line react-hooks/rules-of-hooks
DataTable.use(DT);

const STEP_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8];

const columns = [
  {
    data: "salaryGrade",
    title: "Salary Grade",
    className: "dt-sg-grade dt-nowrap dt-left",
    render: (data, type) => (type === "display" || type === "export" ? `SG ${data}` : data)
  },
  ...STEP_NUMBERS.map((step) => ({
    data: `step${step}`,
    title: `Step ${step}`,
    className: "dt-money dt-nowrap",
    orderable: false,
    defaultContent: "",
    render: (data, type) => {
      if (data === null || data === undefined) return type === "display" ? '<span class="dt-muted">&mdash;</span>' : "";
      if (type === "export") return data;
      return type === "display" ? formatPeso(data) : data;
    }
  }))
];

export default function SalarySchedule() {
  const navigate = useNavigate();
  const API = import.meta.env.VITE_API_URL;
  const isAdmin = getAuthUserFromToken()?.role === "admin";

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");
    if (savedTheme) return savedTheme === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [pageLoading, setPageLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [data, setData] = useState(null);
  const [viewTranche, setViewTranche] = useState(null);
  const [lookupGrade, setLookupGrade] = useState("");
  const [lookupStep, setLookupStep] = useState(1);
  const [settingsDraft, setSettingsDraft] = useState({ tranche: "auto", adoptionRate: 100 });
  const [presetId, setPresetId] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const load = useCallback(async ({ initial = false, tranche } = {}) => {
    if (!getAuthToken()) {
      navigate("/");
      return;
    }
    setError("");
    if (!initial) setRefreshing(true);

    try {
      const [result] = await Promise.all([
        fetchSalarySchedule(API, { tranche }),
        initial ? wait(getNetworkBasedSkeletonDelay()) : null
      ]);
      setData(result);
      setViewTranche(result.schedule?.tranche ?? result.activeTranche);
      if (initial) {
        setSettingsDraft({ tranche: String(result.settings?.tranche ?? "auto"), adoptionRate: result.settings?.adoptionRate ?? 100 });
      }
    } catch (err) {
      setError(err.message || "Failed to load the salary schedule.");
    } finally {
      setPageLoading(false);
      setRefreshing(false);
    }
  }, [API, navigate]);

  useEffect(() => {
    load({ initial: true });
  }, [load]);

  const schedule = data?.schedule;
  const adoptionRate = Number(schedule?.adoptionRate ?? 100);
  const lookupStepCount = lookupGrade ? stepCountForGrade(lookupGrade) : 8;
  const effectiveLookupStep = Math.min(lookupStep, lookupStepCount);
  const lookupCell = lookupGrade ? schedule?.grades?.[Number(lookupGrade) - 1]?.steps?.[effectiveLookupStep - 1] : null;

  const tableData = useMemo(
    () =>
      (schedule?.grades || []).map((grade) => {
        const row = { salaryGrade: grade.salaryGrade, highlightStep: Number(lookupGrade) === grade.salaryGrade ? effectiveLookupStep : 0 };
        STEP_NUMBERS.forEach((step) => {
          row[`step${step}`] = grade.steps[step - 1]?.monthlySalary ?? null;
        });
        return row;
      }),
    [schedule, lookupGrade, effectiveLookupStep]
  );

  const tableOptions = useMemo(() => {
    const title = () =>
      schedule
        ? `${schedule.label} Monthly Salary Schedule (${schedule.legalBasis}) - effective ${schedule.effectiveDate}${adoptionRate < 100 ? ` - ${adoptionRate}%` : ""}`
        : "Salary Schedule";
    const exportOptions = { orthogonal: "export" };

    return {
      paging: false,
      ordering: true,
      order: [[0, "asc"]],
      autoWidth: false,
      orderClasses: false,
      scrollX: true,
      createdRow: (row, rowData) => {
        if (rowData.highlightStep) {
          row.classList.add("sg-row-highlight");
          row.children[rowData.highlightStep]?.classList.add("sg-cell-highlight");
        }
      },
      language: {
        search: "",
        searchPlaceholder: "Search amount or grade…",
        info: "Salary Grades 1 to 33",
        infoFiltered: "(filtered)",
        zeroRecords: "No matching salary grade."
      },
      layout: {
        topStart: {
          buttons: [
            { extend: "copyHtml5", text: "Copy", exportOptions, title },
            { extend: "csvHtml5", text: "CSV", exportOptions, title, filename: `salary-schedule-tranche-${schedule?.tranche || ""}` },
            { extend: "excelHtml5", text: "Excel", exportOptions, title, filename: `salary-schedule-tranche-${schedule?.tranche || ""}` },
            { extend: "print", text: "Print", exportOptions, title }
          ]
        },
        topEnd: "search",
        bottomStart: "info",
        bottomEnd: null
      }
    };
  }, [schedule, adoptionRate]);

  const saveSettings = async (event) => {
    event.preventDefault();
    setSavingSettings(true);
    setError("");
    try {
      const result = await saveSalaryScheduleSettings(API, {
        tranche: settingsDraft.tranche,
        adoptionRate: Number(settingsDraft.adoptionRate)
      });
      setNotice(`${result.message} Payroll now uses ${result.settings.adoptionRate}% of the ${result.settings.tranche === "auto" ? "tranche in effect for each pay period" : `Tranche ${result.settings.tranche} schedule`}.`);
      await load({ tranche: viewTranche });
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  if (pageLoading) {
    return <PageSkeleton dark={isDarkMode} type="dashboard" />;
  }

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const panel = isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-slate-50";
  const controlClass = `rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-500 ${isDarkMode ? "border-slate-600 bg-slate-900 text-slate-100" : "border-slate-300 bg-white text-slate-900"}`;
  const fieldClass = `w-full ${controlClass}`;
  const tranches = data?.tranches || [];
  const presets = data?.lguRatePresets || [];
  // Several classes share a percentage, so remember the one the admin picked.
  const chosenPreset = presets.find((preset) => preset.id === presetId);
  const matchingPreset = chosenPreset && chosenPreset.rate === Number(settingsDraft.adoptionRate)
    ? chosenPreset
    : presets.find((preset) => preset.rate === Number(settingsDraft.adoptionRate));
  const settingsDirty = String(settingsDraft.tranche) !== String(data?.settings?.tranche ?? "auto")
    || Number(settingsDraft.adoptionRate) !== Number(data?.settings?.adoptionRate ?? 100);

  return (
    <AppShell
      isDarkMode={isDarkMode}
      onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      title="Salary Grades"
      subtitle="Philippine government salary schedule (SSL VI, EO No. 64, s. 2024)."
      icon={Banknote}
      headerActions={(
        <button
          type="button"
          onClick={() => load({ tranche: viewTranche })}
          disabled={refreshing}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors disabled:opacity-60 ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200 hover:bg-slate-600" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          Refresh
        </button>
      )}
    >
      <div className="space-y-5 p-5 md:p-6">
        {error && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`} role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {error}
          </div>
        )}
        {notice && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`} role="status">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            {notice}
          </div>
        )}

        <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className={`rounded-xl border p-4 ${panel}`}>
            <p className={`text-sm font-semibold ${strong}`}>Payroll pricing</p>
            <p className={`mt-1 text-sm ${muted}`}>
              Employees&apos; basic monthly pay (Regular and COS) comes from their assigned Salary Grade and Step.
              {data?.settings?.tranche === "auto"
                ? " The tranche in effect on each pay period's start date is used, so January 2027 payroll moves to the Fourth Tranche automatically."
                : ` Payroll is fixed to Tranche ${data?.settings?.tranche}.`}
            </p>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div className={`rounded-lg border p-3 ${isDarkMode ? "border-slate-700" : "border-slate-200 bg-white"}`}>
                <dt className={muted}>Used for payroll today</dt>
                <dd className={`font-semibold ${strong}`}>
                  {tranches.find((tranche) => tranche.tranche === data?.activeTranche)?.label || "—"}
                </dd>
              </div>
              <div className={`rounded-lg border p-3 ${isDarkMode ? "border-slate-700" : "border-slate-200 bg-white"}`}>
                <dt className={muted}>Rate paid</dt>
                <dd className={`font-semibold ${strong}`}>{data?.settings?.adoptionRate ?? 100}% of the schedule</dd>
              </div>
            </dl>
          </div>

          {isAdmin ? (
            <form onSubmit={saveSettings} className={`rounded-xl border p-4 ${panel}`}>
              <p className={`text-sm font-semibold ${strong}`}>Schedule settings <span className={`font-normal ${muted}`}>(admin)</span></p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  <span className={`mb-1 block ${muted}`}>Tranche used by payroll</span>
                  <select
                    className={fieldClass}
                    value={settingsDraft.tranche}
                    onChange={(event) => setSettingsDraft((draft) => ({ ...draft, tranche: event.target.value }))}
                  >
                    <option value="auto">Automatic (by pay period date)</option>
                    {tranches.map((tranche) => (
                      <option key={tranche.tranche} value={String(tranche.tranche)}>
                        Always {tranche.label} ({formatTrancheYear(tranche.effectiveDate)})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm">
                  <span className={`mb-1 block ${muted}`}>LGU income class (EO 64 Sec. 4)</span>
                  <select
                    className={fieldClass}
                    value={matchingPreset?.id || "custom"}
                    onChange={(event) => {
                      const preset = presets.find((item) => item.id === event.target.value);
                      if (!preset) return;
                      setPresetId(preset.id);
                      setSettingsDraft((draft) => ({ ...draft, adoptionRate: preset.rate }));
                    }}
                  >
                    {presets.map((preset) => (
                      <option key={preset.id} value={preset.id}>{preset.label} — {preset.rate}%</option>
                    ))}
                    {!matchingPreset && <option value="custom">Custom — {settingsDraft.adoptionRate}%</option>}
                  </select>
                </label>
              </div>
              <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
                <label className="block text-sm">
                  <span className={`mb-1 block ${muted}`}>Percentage of schedule paid</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="1"
                      max="100"
                      step="0.01"
                      className={`${controlClass} w-28`}
                      value={settingsDraft.adoptionRate}
                      onChange={(event) => setSettingsDraft((draft) => ({ ...draft, adoptionRate: event.target.value }))}
                    />
                    <span className={muted}>%</span>
                  </div>
                </label>
                <button
                  type="submit"
                  disabled={savingSettings || !settingsDirty}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingSettings ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Save settings
                </button>
              </div>
              <p className={`mt-2 text-xs ${muted}`}>
                The class percentages require sanggunian authorization; LGUs that fully adopt the schedule use 100%.
              </p>
            </form>
          ) : (
            <div className={`rounded-xl border p-4 text-sm ${panel} ${muted}`}>
              <p className={`font-semibold ${strong}`}>Who can change what</p>
              <p className="mt-1">HR and admin assign each employee&apos;s Salary Grade and Step from the <strong>Employees</strong> page. Only an admin can change which tranche and LGU percentage payroll uses.</p>
            </div>
          )}
        </section>

        <section className={`rounded-xl border p-4 ${panel}`}>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className={`text-sm font-semibold ${strong}`}>Tranche</p>
              <div className="mt-2 flex flex-wrap gap-2" role="tablist" aria-label="Tranches">
                {tranches.map((tranche) => {
                  const active = viewTranche === tranche.tranche;
                  return (
                    <button
                      key={tranche.tranche}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => load({ tranche: tranche.tranche })}
                      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                        active
                          ? "border-emerald-600 bg-emerald-600 text-white"
                          : isDarkMode
                            ? "border-slate-600 bg-slate-700/60 text-slate-200 hover:bg-slate-700"
                            : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50"
                      }`}
                    >
                      {tranche.label} · {formatTrancheYear(tranche.effectiveDate)}
                      {tranche.tranche === data?.activeTranche && (
                        <span className={`rounded-full px-1.5 text-[11px] ${active ? "bg-white/20" : isDarkMode ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-100 text-emerald-700"}`}>
                          current
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <label className="block text-sm">
                <span className={`mb-1 flex items-center gap-1 ${muted}`}><Search className="h-3.5 w-3.5" /> Quick lookup</span>
                <select className={`${controlClass} w-32`} value={lookupGrade} onChange={(event) => setLookupGrade(event.target.value)}>
                  <option value="">Grade…</option>
                  {Array.from({ length: SALARY_GRADE_COUNT }, (_, index) => (
                    <option key={index + 1} value={index + 1}>SG {index + 1}</option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
              <span className={`mb-1 block ${muted}`}>Step</span>
              <select
                className={`${controlClass} w-28`}
                value={effectiveLookupStep}
                disabled={!lookupGrade}
                onChange={(event) => setLookupStep(Number(event.target.value))}
              >
                {Array.from({ length: lookupStepCount }, (_, index) => (
                  <option key={index + 1} value={index + 1}>Step {index + 1}</option>
                ))}
              </select>
              </label>
              <div className={`min-w-[9rem] rounded-lg border px-3 py-2 text-sm ${isDarkMode ? "border-slate-600 bg-slate-900" : "border-slate-300 bg-white"}`}>
                <span className={`block text-[11px] ${muted}`}>Monthly</span>
                <span className={`font-bold tabular-nums ${strong}`}>{lookupCell ? formatPeso(lookupCell.monthlySalary) : "—"}</span>
              </div>
            </div>
          </div>
          {schedule && (
            <p className={`mt-3 text-xs ${muted}`}>
              {schedule.label} monthly salary schedule ({schedule.legalBasis}), effective {formatEffectiveDate(schedule.effectiveDate)}.
              {adoptionRate < 100 ? ` Amounts shown at ${adoptionRate}% of the national rates, rounded to the nearest peso.` : " Amounts are the full national rates."}
              {" "}SG 33 has two steps only. Daily wage for casual personnel = monthly rate ÷ 22.
            </p>
          )}
        </section>

        <section className={`employee-dt rounded-xl border p-3 md:p-4 ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-white"}`}>
          <DataTable
            key={`tranche-${schedule?.tranche}-${adoptionRate}`}
            data={tableData}
            columns={columns}
            options={tableOptions}
            className="display compact-rows"
          />
        </section>
      </div>
    </AppShell>
  );
}
