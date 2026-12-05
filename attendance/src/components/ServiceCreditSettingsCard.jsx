import { useEffect, useState } from "react";
import { AlertCircle, CalendarRange, CheckCircle, Clock, Loader, Save } from "lucide-react";
import { fetchServiceCreditSettings, saveServiceCreditSettings } from "../utils/serviceCredits";

const METHODS = [
  {
    id: "date_range",
    icon: CalendarRange,
    title: "Date range (days)",
    description: "Enter the dates the service credits were earned and the details of the service. Every day in the range is 1 day of credit, counted automatically."
  },
  {
    id: "overtime_hours",
    icon: Clock,
    title: "Overtime hours (COC)",
    description: "Enter the overtime date, type of day, hours rendered and office order. Workdays earn 1 hour per hour; weekends, holidays and days off 1.5 hours per hour (CSC-DBM JC No. 2, s. 2004). Includes \"Find overtime in the DTR\" suggestions."
  }
];

/**
 * Admin/HR: how service credits are entered on the Service Credits page, for
 * the whole organization. Entries saved the other way keep counting.
 */
export default function ServiceCreditSettingsCard({ dark }) {
  const API = import.meta.env.VITE_API_URL;
  const [entryMethod, setEntryMethod] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    fetchServiceCreditSettings(API)
      .then((data) => {
        setEntryMethod(data.serviceCredits.entryMethod);
        setSaved(data.serviceCredits.entryMethod);
      })
      .catch((err) => setError(err.message || "Failed to load the service credit settings."));
  }, [API]);

  const handleSave = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      const data = await saveServiceCreditSettings(API, { entryMethod });
      setEntryMethod(data.serviceCredits.entryMethod);
      setSaved(data.serviceCredits.entryMethod);
      setSuccess("Saved. New service credits are entered this way; entries already saved keep counting and are edited the way they were saved.");
    } catch (err) {
      setError(err.message || "Failed to save.");
    } finally {
      setBusy(false);
    }
  };

  const card = `rounded-2xl border p-5 sm:p-6 ${dark ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-white"}`;
  const strong = dark ? "text-white" : "text-slate-900";
  const muted = dark ? "text-slate-400" : "text-slate-500";

  return (
    <form onSubmit={handleSave} className={card} aria-labelledby="service-credit-settings-heading">
      <h2 id="service-credit-settings-heading" className={`text-lg font-semibold ${strong}`}>How service credits are entered</h2>
      <p className={`mt-1 text-sm ${muted}`}>Admin and HR use this form on the Service Credits page, for every office. The balance, the 40-hour monthly and 120-hour balance limits, CTO and expiry work the same either way.</p>

      {error && (
        <p role="alert" className={`mt-4 flex items-start gap-2 rounded-lg border p-3 text-sm ${dark ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`}>
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}
        </p>
      )}
      {success && (
        <p role="status" className={`mt-4 flex items-start gap-2 rounded-lg border p-3 text-sm ${dark ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
          <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" />{success}
        </p>
      )}

      {entryMethod === null ? (
        !error && <p className={`mt-4 text-sm ${muted}`}><Loader className="mr-2 inline h-4 w-4 animate-spin" />Loading…</p>
      ) : (
        <fieldset className="mt-4 grid gap-3 md:grid-cols-2">
          <legend className="sr-only">Entry method</legend>
          {METHODS.map((method) => {
            const { id, title, description } = method;
            const MethodIcon = method.icon;
            const selected = entryMethod === id;
            return (
              <label
                key={id}
                className={`flex cursor-pointer gap-3 rounded-xl border p-4 transition ${selected
                  ? (dark ? "border-emerald-400 bg-emerald-500/10" : "border-emerald-500 bg-emerald-50")
                  : (dark ? "border-slate-600 hover:bg-slate-700/50" : "border-slate-200 hover:bg-slate-50")}`}
              >
                <input type="radio" name="entryMethod" value={id} checked={selected} onChange={() => setEntryMethod(id)} className="mt-1 h-4 w-4 accent-emerald-600" />
                <span className="min-w-0">
                  <span className={`flex items-center gap-2 font-semibold ${strong}`}><MethodIcon className="h-4 w-4" />{title}{saved === id && <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${dark ? "bg-slate-700 text-slate-200" : "bg-slate-100 text-slate-600"}`}>Current</span>}</span>
                  <span className={`mt-1 block text-sm ${muted}`}>{description}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}

      <div className="mt-5 flex justify-end">
        <button type="submit" disabled={busy || entryMethod === null || entryMethod === saved} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
          {busy ? <Loader className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
        </button>
      </div>
    </form>
  );
}
