import { useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle, Landmark, Loader, Plus, RotateCcw, Save, Trash2, Undo2 } from "lucide-react";

const API = () => import.meta.env.VITE_API_URL || "";

const clone = (value) => JSON.parse(JSON.stringify(value));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const peso = (value) => Number(value || 0).toLocaleString("en-PH", { style: "currency", currency: "PHP" });

// One row per editable number: [section, key, label, unit]
const AGENCIES = [
  {
    id: "gsis",
    title: "GSIS",
    basis: "RA 8291 · regular (plantilla) employees · % of monthly basic salary, no ceiling",
    fields: [
      ["employeeRate", "Personal share", "%"],
      ["employerRate", "Government share", "%"]
    ]
  },
  {
    id: "philhealth",
    title: "PhilHealth",
    basis: "RA 11223 · % of monthly basic salary within the floor and ceiling",
    fields: [
      ["employeeRate", "Employee share", "%"],
      ["employerRate", "Employer share", "%"],
      ["floor", "Salary floor", "₱"],
      ["ceiling", "Salary ceiling", "₱"]
    ]
  },
  {
    id: "pagibig",
    title: "Pag-IBIG (HDMF)",
    basis: "HDMF Circular 460 · % of monthly compensation up to the maximum fund salary",
    fields: [
      ["employeeRate", "Employee share", "%"],
      ["employerRate", "Employer share", "%"],
      ["employeeRateLow", "Employee share, low income", "%"],
      ["lowThreshold", "Low income up to", "₱"],
      ["maxFundSalary", "Maximum fund salary", "₱"]
    ]
  },
  {
    id: "sss",
    title: "SSS",
    basis: "SSS Circular 2024-006 · COS/JO with written consent (paid in full as voluntary members)",
    fields: [
      ["employeeRate", "Employee share", "%"],
      ["employerRate", "Employer share", "%"],
      ["minMsc", "Minimum salary credit", "₱"],
      ["maxMsc", "Maximum salary credit", "₱"],
      ["mscStep", "Salary credit step", "₱"],
      ["ecThreshold", "EC higher rate from", "₱"],
      ["ecLow", "EC below threshold", "₱"],
      ["ecHigh", "EC at/above threshold", "₱"]
    ]
  }
];

const EWT_OPTIONS = [10, 15, 5, 2, 1];

export default function DeductionSettingsCard({ dark, token }) {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`${API()}/api/deduction-settings`, { headers: { Authorization: `Bearer ${token}` } });
        const body = await res.json();
        if (!active) return;
        if (!res.ok) throw new Error(body.message || "Failed to load government deduction settings.");
        setData(body);
        setDraft(clone(body.settings));
        if (window.location.hash === "#government-deductions") {
          window.requestAnimationFrame(() => document.getElementById("government-deductions")?.scrollIntoView({ behavior: "smooth" }));
        }
      } catch (err) {
        if (active) setError(err.message || "Failed to load government deduction settings.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [token]);

  const canEdit = Boolean(data?.canEdit);
  const defaults = data?.defaults;
  const isDirty = useMemo(() => Boolean(data && draft && !same(data.settings, draft)), [data, draft]);
  const matchesDefaults = useMemo(() => Boolean(defaults && draft && same(defaults, draft)), [defaults, draft]);

  const strong = dark ? "text-white" : "text-slate-900";
  const muted = dark ? "text-slate-400" : "text-slate-600";
  const panel = `rounded-xl border p-4 ${dark ? "border-slate-700 bg-slate-900/30" : "border-slate-200 bg-slate-50/60"}`;
  const inputBase = `w-full rounded-lg border px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-70 ${dark ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`;
  const changedRing = dark ? "ring-2 ring-amber-400/60" : "ring-2 ring-amber-300";

  const setField = (section, key, value) => {
    setSuccess("");
    setDraft((current) => ({ ...current, [section]: { ...current[section], [key]: value } }));
  };

  const setBracket = (index, key, value) => {
    setSuccess("");
    setDraft((current) => {
      const brackets = current.tax.brackets.map((row, i) => (i === index ? { ...row, [key]: value } : row));
      return { ...current, tax: { ...current.tax, brackets } };
    });
  };

  const numberField = (section, key, label, unit) => {
    const value = draft?.[section]?.[key];
    const defaultValue = defaults?.[section]?.[key];
    const changed = defaultValue !== undefined && Number(value) !== Number(defaultValue);
    const id = `ded-${section}-${key}`;
    return (
      <div key={id}>
        <label htmlFor={id} className={`mb-1 block text-xs font-medium ${muted}`}>{label}</label>
        <div className="relative">
          {unit === "₱" && <span className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm ${muted}`}>₱</span>}
          <input
            id={id}
            type="number"
            min="0"
            step={unit === "%" ? "0.01" : "1"}
            value={value ?? ""}
            disabled={!canEdit || draft?.[section]?.enabled === false}
            onChange={(event) => setField(section, key, event.target.value === "" ? "" : Number(event.target.value))}
            className={`${inputBase} ${unit === "₱" ? "pl-7" : "pr-8"} ${changed ? changedRing : ""}`}
          />
          {unit === "%" && <span className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm ${muted}`}>%</span>}
        </div>
        {changed && (
          <p className={`mt-1 text-[11px] ${dark ? "text-amber-300" : "text-amber-700"}`}>
            Statutory: {unit === "₱" ? peso(defaultValue) : `${defaultValue}%`}
          </p>
        )}
      </div>
    );
  };

  const toggle = (section, label) => (
    <label className={`inline-flex items-center gap-2 text-sm ${dark ? "text-slate-200" : "text-slate-700"}`}>
      <input
        type="checkbox"
        checked={draft?.[section]?.enabled !== false}
        disabled={!canEdit}
        onChange={(event) => setField(section, "enabled", event.target.checked)}
      />
      {label}
    </label>
  );

  const submit = async (body) => {
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const res = await fetch(`${API()}/api/deduction-settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body)
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.message || "Failed to save government deduction settings.");
      setData(result);
      setDraft(clone(result.settings));
      setSuccess(result.message || "Saved.");
    } catch (err) {
      setError(err.message || "Failed to save government deduction settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => submit({ settings: draft });
  const handleResetDefaults = () => {
    if (window.confirm("Reset every government deduction rate to the 2026 statutory values?")) submit({ reset: true });
  };

  return (
    <section
      className={`rounded-2xl border shadow-xl overflow-hidden ${dark ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"}`}
      aria-labelledby="deduction-settings-heading"
    >
      <div className={`px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3 ${dark ? "border-slate-700" : "border-slate-200"}`}>
        <div className="flex items-center gap-2">
          <Landmark className="w-5 h-5 text-emerald-600" />
          <div>
            <h2 id="deduction-settings-heading" className={`font-semibold ${strong}`}>Government Deductions</h2>
            <p className={`text-xs ${muted}`}>
              {canEdit ? "Admin & HR" : "Read only"} · rates used by payroll for GSIS, PhilHealth, Pag-IBIG, SSS and BIR tax.
            </p>
          </div>
        </div>
        {data && (
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
            data.customized
              ? dark ? "border-amber-500/40 bg-amber-500/10 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-800"
              : dark ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
          >
            {data.customized ? "Custom rates" : "2026 statutory rates"}
          </span>
        )}
      </div>

      <div className="p-6 md:p-8 space-y-5">
        {loading && <p className={`flex items-center gap-2 text-sm ${muted}`}><Loader className="h-4 w-4 animate-spin" /> Loading deduction settings…</p>}

        {draft && (
          <>
            {data?.updatedAt && data.customized && (
              <p className={`text-xs ${muted}`}>
                Last changed {new Date(data.updatedAt).toLocaleString("en-PH")}{data.updatedByName ? ` by ${data.updatedByName}` : ""}.
              </p>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {AGENCIES.map((agency) => (
                <div key={agency.id} className={panel}>
                  <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className={`font-semibold ${strong}`}>{agency.title}</h3>
                      <p className={`text-xs ${muted}`}>{agency.basis}</p>
                    </div>
                    {toggle(agency.id, "Deduct")}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {agency.fields.map(([key, label, unit]) => numberField(agency.id, key, label, unit))}
                  </div>
                </div>
              ))}
            </div>

            <div className={panel}>
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className={`font-semibold ${strong}`}>BIR withholding tax table (monthly)</h3>
                  <p className={`text-xs ${muted}`}>
                    Tax = base tax + rate × (taxable compensation − over). Taxable compensation excludes the employee GSIS,
                    PhilHealth and Pag-IBIG shares and PERA/RATA. Default: TRAIN table, 2023 onwards.
                  </p>
                </div>
                {toggle("tax", "Withhold tax")}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className={`text-left text-xs ${muted}`}>
                      <th className="py-1 pr-2 font-medium">#</th>
                      <th className="py-1 pr-2 font-medium">Over (₱)</th>
                      <th className="py-1 pr-2 font-medium">Base tax (₱)</th>
                      <th className="py-1 pr-2 font-medium">Rate on excess (%)</th>
                      <th className="py-1" aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    <tr className={muted}>
                      <td className="py-1 pr-2 text-xs">0</td>
                      <td colSpan={4} className="py-1 pr-2 text-xs">Up to the first bracket: no withholding tax</td>
                    </tr>
                    {draft.tax.brackets.map((row, index) => (
                      <tr key={index}>
                        <td className={`py-1 pr-2 text-xs ${muted}`}>{index + 1}</td>
                        {["over", "base", "rate"].map((key) => (
                          <td key={key} className="py-1 pr-2">
                            <input
                              type="number"
                              min="0"
                              step={key === "rate" ? "0.01" : "0.01"}
                              aria-label={`Bracket ${index + 1} ${key}`}
                              value={row[key]}
                              disabled={!canEdit || draft.tax.enabled === false}
                              onChange={(event) => setBracket(index, key, event.target.value === "" ? "" : Number(event.target.value))}
                              className={`${inputBase} ${defaults?.tax?.brackets?.[index] && Number(defaults.tax.brackets[index][key]) !== Number(row[key]) ? changedRing : ""}`}
                            />
                          </td>
                        ))}
                        <td className="py-1 text-right">
                          {canEdit && draft.tax.brackets.length > 1 && (
                            <button
                              type="button"
                              aria-label={`Remove bracket ${index + 1}`}
                              onClick={() => setDraft((current) => ({ ...current, tax: { ...current.tax, brackets: current.tax.brackets.filter((_, i) => i !== index) } }))}
                              className={`rounded-lg p-2 ${dark ? "text-slate-400 hover:bg-slate-700" : "text-slate-500 hover:bg-slate-100"}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
                {canEdit && draft.tax.brackets.length < 10 ? (
                  <button
                    type="button"
                    onClick={() => setDraft((current) => {
                      const last = current.tax.brackets[current.tax.brackets.length - 1] || { over: 0, base: 0, rate: 0 };
                      return { ...current, tax: { ...current.tax, brackets: [...current.tax.brackets, { over: Number(last.over) + 100000, base: 0, rate: Number(last.rate) }] } };
                    })}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${dark ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add bracket
                  </button>
                ) : <span />}
                <div className="w-48">{numberField("tax", "percentageTaxRate", "COS/JO percentage tax", "%")}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div className={panel}>
                <h3 className={`font-semibold ${strong}`}>Defaults for COS / Job Order</h3>
                <p className={`mb-3 text-xs ${muted}`}>
                  Applied to new salary profiles and payroll entries. Each employee can still be changed in Accounting.
                </p>
                <div className="space-y-3">
                  <div>
                    <label htmlFor="ded-cos-contrib" className={`mb-1 block text-xs font-medium ${muted}`}>SSS / PhilHealth / Pag-IBIG</label>
                    <select
                      id="ded-cos-contrib"
                      value={draft.cosJoDefaults.contributionMode}
                      disabled={!canEdit}
                      onChange={(event) => setField("cosJoDefaults", "contributionMode", event.target.value)}
                      className={inputBase}
                    >
                      <option value="none">Not deducted (worker pays directly)</option>
                      <option value="voluntary">Deduct (written consent on file, AO 43)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ded-cos-tax" className={`mb-1 block text-xs font-medium ${muted}`}>Tax (RMC 51-2018)</label>
                    <select
                      id="ded-cos-tax"
                      value={draft.cosJoDefaults.taxMode}
                      disabled={!canEdit}
                      onChange={(event) => setField("cosJoDefaults", "taxMode", event.target.value)}
                      className={inputBase}
                    >
                      <option value="ewt_pt">No sworn declaration: EWT + percentage tax</option>
                      <option value="pt_only">Sworn declaration, ≤ ₱250k: percentage tax only</option>
                      <option value="none">Sworn declaration, 8% option: none</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="ded-cos-ewt" className={`mb-1 block text-xs font-medium ${muted}`}>Expanded withholding tax rate</label>
                    <select
                      id="ded-cos-ewt"
                      value={draft.cosJoDefaults.ewtRate}
                      disabled={!canEdit}
                      onChange={(event) => setField("cosJoDefaults", "ewtRate", Number(event.target.value))}
                      className={inputBase}
                    >
                      {EWT_OPTIONS.map((rate) => <option key={rate} value={rate}>{rate}%</option>)}
                    </select>
                  </div>
                </div>
              </div>

              <div className={panel}>
                <h3 className={`font-semibold ${strong}`}>Other rules</h3>
                <div className="mt-3 space-y-3">
                  <label className={`flex items-start gap-2 text-sm ${dark ? "text-slate-200" : "text-slate-700"}`}>
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={!draft.regularDefaults.allowanceTaxable}
                      disabled={!canEdit}
                      onChange={(event) => setField("regularDefaults", "allowanceTaxable", !event.target.checked)}
                    />
                    <span>
                      Regular employees&apos; allowance is PERA/RATA (non-taxable) by default
                      <span className={`block text-xs ${muted}`}>RR 8-2000 / RMC 23-2014</span>
                    </span>
                  </label>
                  <label className={`flex items-start gap-2 text-sm ${dark ? "text-slate-200" : "text-slate-700"}`}>
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={draft.prorateJobOrder}
                      disabled={!canEdit}
                      onChange={(event) => { setSuccess(""); setDraft((current) => ({ ...current, prorateJobOrder: event.target.checked })); }}
                    />
                    <span>
                      Prorate Job Order contributions by pay period
                      <span className={`block text-xs ${muted}`}>A 1–15 payroll deducts half of the monthly contribution.</span>
                    </span>
                  </label>
                </div>
              </div>
            </div>

            <p className={`text-xs ${muted}`}>
              Changes apply to payroll computed after saving. Salary records already saved keep their amounts until they are recomputed.
            </p>
          </>
        )}

        {error && (
          <div className={`p-3 rounded-lg border flex items-start gap-2 ${dark ? "bg-red-500/10 border-red-500/30" : "bg-red-50 border-red-200"}`}>
            <AlertCircle className={`w-4 h-4 mt-0.5 ${dark ? "text-red-300" : "text-red-500"}`} />
            <p className={`text-sm ${dark ? "text-red-200" : "text-red-700"}`}>{error}</p>
          </div>
        )}
        {success && (
          <div className={`p-3 rounded-lg border flex items-start gap-2 ${dark ? "bg-green-500/10 border-green-500/30" : "bg-green-50 border-green-200"}`}>
            <CheckCircle className={`w-4 h-4 mt-0.5 ${dark ? "text-green-300" : "text-green-600"}`} />
            <p className={`text-sm ${dark ? "text-green-200" : "text-green-700"}`}>{success}</p>
          </div>
        )}

        {canEdit && draft && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleResetDefaults}
              disabled={saving || (matchesDefaults && !data?.customized)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed ${dark ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}
            >
              <RotateCcw className="w-4 h-4" /> Reset to 2026 rates
            </button>
            <button
              type="button"
              onClick={() => { setDraft(clone(data.settings)); setError(""); }}
              disabled={!isDirty || saving}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed ${dark ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}
            >
              <Undo2 className="w-4 h-4" /> Discard changes
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={!isDirty || saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? <Loader className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save deductions
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
