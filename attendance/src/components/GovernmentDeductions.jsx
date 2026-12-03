// Per-employee government deduction settings and the payslip breakdown.
// The backend (backend/utils/governmentDeductions.js) is the source of truth;
// these defaults only mirror it so the form shows the right choices.

import { Link } from "react-router-dom";

const FALLBACK_CONFIG = {
  gsis: { enabled: true, employeeRate: 9, employerRate: 12 },
  philhealth: { enabled: true, employeeRate: 2.5, employerRate: 2.5 },
  pagibig: { enabled: true, employeeRate: 2, employerRate: 2, maxFundSalary: 10000 },
  sss: { enabled: true },
  tax: { enabled: true, percentageTaxRate: 3 },
  regularDefaults: { allowanceTaxable: false },
  cosJoDefaults: { contributionMode: "none", taxMode: "ewt_pt", ewtRate: 10 }
};

const defaultsFor = (category, config) => {
  const cfg = config || FALLBACK_CONFIG;
  return category === "regular"
    ? { contributionMode: "mandatory", taxMode: "compensation", ewtRate: cfg.cosJoDefaults.ewtRate / 100, allowanceTaxable: cfg.regularDefaults.allowanceTaxable }
    : { contributionMode: cfg.cosJoDefaults.contributionMode, taxMode: cfg.cosJoDefaults.taxMode, ewtRate: cfg.cosJoDefaults.ewtRate / 100, allowanceTaxable: true };
};

const EWT_RATE_OPTIONS = [
  { value: 0.1, label: "10% — professional, income ≤ ₱3M" },
  { value: 0.15, label: "15% — professional, income > ₱3M" },
  { value: 0.05, label: "5% — professional, sworn decl., > ₱250k" },
  { value: 0.02, label: "2% — non-professional services" },
  { value: 0.01, label: "1% — supplies / goods" }
];

const resolveDeductionOptions = (options, category, config) => {
  const isRegular = category === "regular";
  const defaults = defaultsFor(category, config);
  const input = options && typeof options === "object" ? options : {};
  return {
    contributionMode: isRegular
      ? "mandatory"
      : ["voluntary", "none"].includes(input.contributionMode) ? input.contributionMode : defaults.contributionMode,
    taxMode: isRegular
      ? (["compensation", "none"].includes(input.taxMode) ? input.taxMode : defaults.taxMode)
      : (["ewt_pt", "pt_only", "none"].includes(input.taxMode) ? input.taxMode : defaults.taxMode),
    ewtRate: EWT_RATE_OPTIONS.some((option) => option.value === Number(input.ewtRate)) ? Number(input.ewtRate) : defaults.ewtRate,
    allowanceTaxable: input.allowanceTaxable === undefined ? defaults.allowanceTaxable : Boolean(input.allowanceTaxable)
  };
};

const formatMoney = (value) => Number(value || 0).toLocaleString("en-PH", { style: "currency", currency: "PHP" });

const peso = (value) => Number(value || 0).toLocaleString("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 0 });

export function GovernmentDeductionSettings({ category, value, onChange, isDarkMode, disabled = false, config = null }) {
  const cfg = config || FALLBACK_CONFIG;
  const options = resolveDeductionOptions(value, category, cfg);
  const employerShares = [
    cfg.gsis.enabled && `GSIS ${cfg.gsis.employerRate}%`,
    cfg.philhealth.enabled && `PhilHealth ${cfg.philhealth.employerRate}%`,
    cfg.pagibig.enabled && `Pag-IBIG ${cfg.pagibig.employerRate}%`
  ].filter(Boolean);
  const update = (patch) => onChange({ ...options, ...patch });
  const isRegular = category === "regular";
  const fieldClass = `w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`;
  const labelClass = `block text-xs font-medium mb-1 ${isDarkMode ? "text-slate-300" : "text-slate-600"}`;
  const noteClass = `text-xs ${isDarkMode ? "text-slate-400" : "text-slate-500"}`;

  return (
    <fieldset
      disabled={disabled}
      className={`col-span-2 rounded-lg border p-3 space-y-2 ${disabled ? "opacity-60" : ""} ${isDarkMode ? "border-slate-600 bg-slate-800/40" : "border-slate-200 bg-slate-50"}`}
    >
      <legend className={`px-1 text-xs font-semibold uppercase tracking-wide ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>
        Government deductions
      </legend>

      {isRegular ? (
        <>
          <p className={noteClass}>
            Regular (plantilla) employee:{" "}
            {[
              cfg.gsis.enabled && `GSIS ${cfg.gsis.employeeRate}%`,
              cfg.philhealth.enabled && `PhilHealth ${cfg.philhealth.employeeRate}%`,
              cfg.pagibig.enabled && `Pag-IBIG ${cfg.pagibig.employeeRate}% (fund salary up to ${peso(cfg.pagibig.maxFundSalary)})`,
              cfg.tax.enabled && "BIR withholding tax"
            ].filter(Boolean).join(", ") || "no government deductions enabled"}.
            {employerShares.length > 0 && <>{" "}Employer shares ({employerShares.join(", ")}) are computed for remittance.</>}
            {" "}<SettingsLink isDarkMode={isDarkMode} />
          </p>
          <div className="grid grid-cols-1 gap-2">
            <div>
              <label className={labelClass} htmlFor={`tax-mode-${category}`}>Withholding tax</label>
              <select id={`tax-mode-${category}`} value={options.taxMode} onChange={(event) => update({ taxMode: event.target.value })} className={fieldClass}>
                <option value="compensation">BIR table on compensation</option>
                <option value="none">Exempt / not withheld</option>
              </select>
            </div>
            <label className={`flex items-start gap-2 text-sm ${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>
              <input type="checkbox" className="mt-1" checked={!options.allowanceTaxable} onChange={(event) => update({ allowanceTaxable: !event.target.checked })} />
              <span>Allowance is PERA/RATA (non-taxable)</span>
            </label>
          </div>
        </>
      ) : (
        <>
          <p className={noteClass}>
            COS/JO: not covered by GSIS. SSS, PhilHealth and Pag-IBIG are deducted only with the worker&apos;s written
            consent (AO No. 43, s. 2026) at self-employed/voluntary rates, with no employer share.
            {" "}<SettingsLink isDarkMode={isDarkMode} />
          </p>
          <div className="grid grid-cols-1 gap-2">
            <div>
              <label className={labelClass} htmlFor={`contribution-mode-${category}`}>SSS / PhilHealth / Pag-IBIG</label>
              <select id={`contribution-mode-${category}`} value={options.contributionMode} onChange={(event) => update({ contributionMode: event.target.value })} className={fieldClass}>
                <option value="none">Not deducted (worker pays directly)</option>
                <option value="voluntary">Deduct, with written consent</option>
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor={`tax-mode-${category}`}>Tax (RMC 51-2018)</label>
              <select id={`tax-mode-${category}`} value={options.taxMode} onChange={(event) => update({ taxMode: event.target.value })} className={fieldClass}>
                <option value="ewt_pt">No sworn declaration: EWT + {cfg.tax.percentageTaxRate}% PT</option>
                <option value="pt_only">Sworn decl., ≤ ₱250k: {cfg.tax.percentageTaxRate}% PT only</option>
                <option value="none">Sworn decl., 8% option: none</option>
              </select>
            </div>
            {options.taxMode === "ewt_pt" && (
              <div>
                <label className={labelClass} htmlFor={`ewt-rate-${category}`}>Expanded withholding tax rate</label>
                <select id={`ewt-rate-${category}`} value={options.ewtRate} onChange={(event) => update({ ewtRate: Number(event.target.value) })} className={fieldClass}>
                  {EWT_RATE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </div>
            )}
          </div>
        </>
      )}
    </fieldset>
  );
}

function SettingsLink({ isDarkMode }) {
  return (
    <Link to="/settings#government-deductions" className={`font-medium underline ${isDarkMode ? "text-emerald-300" : "text-emerald-700"}`}>
      Rates are set in Settings.
    </Link>
  );
}

const MODE_LABELS = {
  compensation: "BIR withholding on compensation",
  ewt_pt: "Expanded withholding + percentage tax",
  pt_only: "Percentage tax (sworn declaration)",
  none: "No tax withheld"
};

export function GovernmentDeductionBreakdown({ breakdown, isDarkMode }) {
  if (!breakdown) return null;
  const rows = [
    ["GSIS", breakdown.gsis, "Basic salary"],
    ["SSS", breakdown.sss, "Monthly salary credit"],
    ["PhilHealth", breakdown.philhealth, "Premium base"],
    ["Pag-IBIG", breakdown.pagibig, "Fund salary"]
  ].filter(([, row]) => row && (Number(row.employee) > 0 || Number(row.employer) > 0));
  const tax = breakdown.tax || {};
  const prorated = Number(breakdown.periodFraction) > 0 && Number(breakdown.periodFraction) < 1;
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const border = isDarkMode ? "border-slate-700" : "border-slate-200";

  return (
    <div className={`rounded-lg border text-xs ${border}`}>
      <div className={`px-3 py-2 font-semibold uppercase tracking-wide ${isDarkMode ? "bg-slate-800 text-slate-300" : "bg-slate-50 text-slate-600"}`}>
        Government deductions
      </div>
      {rows.length > 0 ? (
        <table className="w-full">
          <thead>
            <tr className={muted}>
              <th className="px-3 py-1 text-left font-medium">Agency</th>
              <th className="px-3 py-1 text-right font-medium">Base</th>
              <th className="px-3 py-1 text-right font-medium">Employee</th>
              <th className="px-3 py-1 text-right font-medium">Employer</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, row, baseLabel]) => (
              <tr key={label} className={`border-t ${border}`}>
                <td className="px-3 py-1">{label}</td>
                <td className="px-3 py-1 text-right" title={baseLabel}>{formatMoney(row.base)}</td>
                <td className="px-3 py-1 text-right font-medium">{formatMoney(row.employee)}</td>
                <td className="px-3 py-1 text-right">{formatMoney(Number(row.employer || 0) + Number(row.ec || 0))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className={`px-3 py-2 ${muted}`}>No SSS / PhilHealth / Pag-IBIG deducted for this employee.</p>
      )}
      <div className={`border-t px-3 py-2 space-y-1 ${border}`}>
        <p><span className={muted}>Tax:</span> {MODE_LABELS[tax.mode] || MODE_LABELS.none}</p>
        {tax.mode === "compensation" && (
          <p><span className={muted}>Taxable compensation:</span> {formatMoney(tax.taxableIncome)} → withholding <strong>{formatMoney(tax.withholding)}</strong></p>
        )}
        {(tax.mode === "ewt_pt" || tax.mode === "pt_only") && (
          <p>
            <span className={muted}>Income payment:</span> {formatMoney(tax.taxableIncome)}
            {tax.mode === "ewt_pt" && <> · EWT {Math.round(Number(tax.ewtRate) * 100)}% <strong>{formatMoney(tax.ewt)}</strong></>}
            {" "}· Percentage tax {Number(tax.percentageTaxRate || 3)}% <strong>{formatMoney(tax.percentageTax)}</strong>
          </p>
        )}
        {Number(breakdown.nonTaxableAllowance) > 0 && (
          <p><span className={muted}>Non-taxable allowance (PERA/RATA):</span> {formatMoney(breakdown.nonTaxableAllowance)}</p>
        )}
        {prorated && rows.length > 0 && (
          <p className={muted}>Monthly contributions prorated to {Math.round(Number(breakdown.periodFraction) * 100)}% of the month for this pay period.</p>
        )}
        <p><span className={muted}>Employer (government) share, not deducted:</span> <strong>{formatMoney(breakdown.employerTotal)}</strong></p>
      </div>
    </div>
  );
}
