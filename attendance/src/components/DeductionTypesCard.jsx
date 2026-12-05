import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle, HandCoins, Loader, Plus, Save, Trash2 } from "lucide-react";
import { loadPayslipSettings, savePayslipSettings } from "../utils/organization";
import { DEDUCTION_GROUPS, DEFAULT_DEDUCTION_TYPES, DEFAULT_MINIMUM_NET_PAY } from "../utils/deductionTypes";

const newId = () => `custom_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/**
 * Admin: the loan / deduction lines printed on the payslip (rename, hide,
 * add) and the minimum net take-home pay that loans may not go below.
 */
export default function DeductionTypesCard({ dark }) {
  const [types, setTypes] = useState(null);
  const [minimumNetPay, setMinimumNetPay] = useState(String(DEFAULT_MINIMUM_NET_PAY));
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const apply = (payslip) => {
    const next = Array.isArray(payslip?.deductionTypes) && payslip.deductionTypes.length ? payslip.deductionTypes : DEFAULT_DEDUCTION_TYPES;
    const minimum = String(payslip?.minimumNetPay ?? DEFAULT_MINIMUM_NET_PAY);
    setTypes(next.map((type) => ({ ...type })));
    setMinimumNetPay(minimum);
    setSaved(JSON.stringify({ types: next, minimum }));
  };

  useEffect(() => {
    loadPayslipSettings()
      .then((data) => apply(data.payslip))
      .catch((err) => setError(err.message || "Failed to load the deduction types."));
  }, []);

  const isDirty = types && JSON.stringify({ types, minimum: minimumNetPay }) !== saved;
  const update = (id, changes) => setTypes((current) => current.map((type) => (type.id === id ? { ...type, ...changes } : type)));
  const addType = () => setTypes((current) => [...current, { id: newId(), label: "", group: "other", active: true, builtIn: false }]);
  const removeType = (id) => setTypes((current) => current.filter((type) => type.id !== id));

  const handleSave = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    const minimum = Number(minimumNetPay);
    if (minimumNetPay === "" || !Number.isFinite(minimum) || minimum < 0 || minimum > 100000) {
      setError("Enter a minimum net take-home pay from 0 to 100,000.");
      return;
    }
    if (types.some((type) => !type.builtIn && !type.label.trim())) {
      setError("Give every added deduction type a name (or remove it).");
      return;
    }
    setBusy(true);
    try {
      const data = await savePayslipSettings({
        minimumNetPay: minimum,
        deductionTypes: types.map(({ id, label, group, active }) => ({ id, label: label.trim(), group, active }))
      });
      apply(data.payslip);
      setSuccess("Saved. Changes apply to payroll prepared from now on; saved payslips keep their amounts.");
    } catch (err) {
      setError(err.message || "Failed to save.");
    } finally {
      setBusy(false);
    }
  };

  const strong = dark ? "text-white" : "text-slate-900";
  const muted = dark ? "text-slate-400" : "text-slate-600";
  const rule = dark ? "border-slate-700" : "border-slate-200";
  const labelClass = `block text-sm font-medium mb-1 ${dark ? "text-slate-200" : "text-slate-700"}`;
  const input = `w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 ${dark ? "bg-slate-900 border-slate-600 text-white placeholder-slate-500" : "bg-white border-slate-300 text-slate-900 placeholder-slate-400"}`;

  return (
    <section className={`rounded-2xl border shadow-xl overflow-hidden ${dark ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"}`} aria-labelledby="deduction-types-heading">
      <div className={`px-6 py-4 border-b flex items-center gap-3 ${rule}`}>
        <HandCoins className="h-5 w-5 text-emerald-600" />
        <div>
          <h2 id="deduction-types-heading" className={`font-semibold ${strong}`}>Loan & Deduction Types</h2>
          <p className={`text-xs ${muted}`}>Admin only · the loan lines printed on payslips and the minimum take-home pay. Each employee&apos;s loans are entered under Payroll ▸ Loans &amp; Deductions.</p>
        </div>
      </div>

      {!types ? (
        <div className={`p-6 text-sm ${muted}`}>{error || <><Loader className="mr-2 inline h-4 w-4 animate-spin" />Loading…</>}</div>
      ) : (
        <form onSubmit={handleSave} className="space-y-6 p-6">
          <div className="max-w-sm">
            <label htmlFor="minimum-net-pay" className={labelClass}>Minimum net take-home pay (₱ a month)</label>
            <input id="minimum-net-pay" type="number" min="0" max="100000" step="0.01" className={input} value={minimumNetPay} onChange={(event) => setMinimumNetPay(event.target.value)} />
            <p className={`mt-1 text-xs ${muted}`}>
              GAA (Authorized Deductions): deductions may not bring monthly net pay below ₱5,000. Loans that would are skipped and printed as undeducted. Set 0 to always deduct.
            </p>
          </div>

          {DEDUCTION_GROUPS.map((group) => {
            const groupTypes = types.filter((type) => type.group === group.id);
            return (
              <fieldset key={group.id} className="space-y-2">
                <legend className={`text-sm font-semibold ${strong}`}>{group.label}</legend>
                <p className={`text-xs ${muted}`}>
                  {group.id === "other"
                    ? "Banks, cooperatives, insurers and associations: taken after GSIS and Pag-IBIG, in the order incurred."
                    : `Taken right after tax and contributions. Printed under ${group.id === "gsis" ? "GSIS" : "HDMF"} on the payslip.`}
                </p>
                <div className={`divide-y rounded-lg border ${rule} ${dark ? "divide-slate-700" : "divide-slate-200"}`}>
                  {groupTypes.map((type) => (
                    <div key={type.id} className="grid items-end gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto]">
                      <label className="block">
                        <span className={`mb-1 block text-xs font-medium ${muted}`}>Name on payslip</span>
                        <input className={input} value={type.label} maxLength={80} onChange={(event) => update(type.id, { label: event.target.value })} placeholder={type.builtIn ? "" : "e.g. DBP Salary Loan"} />
                      </label>
                      {type.builtIn ? (
                        <div className={`pb-2 text-xs ${muted}`}>Built-in</div>
                      ) : (
                        <label className="block">
                          <span className={`mb-1 block text-xs font-medium ${muted}`}>Group</span>
                          <select className={input} value={type.group} onChange={(event) => update(type.id, { group: event.target.value })}>
                            {DEDUCTION_GROUPS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                          </select>
                        </label>
                      )}
                      <div className="flex items-center gap-3 pb-2">
                        <label className={`inline-flex items-center gap-2 text-sm ${strong}`}>
                          <input type="checkbox" checked={type.active !== false} onChange={(event) => update(type.id, { active: event.target.checked })} />
                          Show
                        </label>
                        {!type.builtIn && (
                          <button type="button" onClick={() => removeType(type.id)} className="rounded-md p-1 text-red-600 hover:bg-red-500/10" aria-label={`Remove ${type.label || "deduction type"}`}>
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </fieldset>
            );
          })}

          <p className={`text-xs ${muted}`}>Hidden types are not offered for new deductions and are left off payslips unless the payslip has an amount for them.</p>

          {error && <p role="alert" className={`flex items-start gap-2 text-sm ${dark ? "text-red-300" : "text-red-700"}`}><AlertCircle className="mt-0.5 h-4 w-4" />{error}</p>}
          {success && <p role="status" className={`flex items-start gap-2 text-sm ${dark ? "text-emerald-300" : "text-emerald-700"}`}><CheckCircle className="mt-0.5 h-4 w-4" />{success}</p>}

          <div className="flex flex-wrap justify-between gap-2">
            <button type="button" onClick={addType} className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${dark ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}>
              <Plus className="h-4 w-4" /> Add deduction type
            </button>
            <button type="submit" disabled={busy || !isDirty} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60">
              {busy ? <Loader className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save deduction types
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
