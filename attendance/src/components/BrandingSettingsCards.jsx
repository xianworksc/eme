import { useEffect, useRef, useState } from "react";
import { AlertCircle, Building2, CheckCircle, ImagePlus, Loader, Receipt, Save, Trash2 } from "lucide-react";
import {
  DEFAULT_PAYSLIP_SETTINGS,
  EMPLOYEE_CATEGORY_OPTIONS,
  assetUrl,
  loadOrganizationSettings,
  loadPayslipSettings,
  saveOrganizationSettings,
  savePayslipSettings,
  uploadBrandingImage
} from "../utils/organization";

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

const ORGANIZATION_FIELDS = [
  { key: "name", maxLength: 150, label: "Organization name", placeholder: "e.g. Municipality of Bongabong", required: true, wide: true, help: "Shown in the sidebar, login page, reports and payslip header." },
  { key: "systemName", maxLength: 120, label: "System name", placeholder: "Attendance & Payroll Management", wide: true },
  { key: "address", maxLength: 200, label: "Address", placeholder: "e.g. Victoria, Oriental Mindoro 5205 Philippines", wide: true },
  { key: "email", maxLength: 120, label: "Contact email", placeholder: "office@example.gov.ph", type: "email" },
  { key: "website", maxLength: 150, label: "Website", placeholder: "www.example.gov.ph" },
  { key: "phone", maxLength: 60, label: "Phone", placeholder: "(+63) 900 000 0000" },
  { key: "emailDomain", maxLength: 100, label: "Employee email domain", placeholder: "example.gov.ph", help: "Used to suggest emails for new employees." }
];

function useCardStyles(dark) {
  return {
    card: `rounded-2xl border shadow-xl overflow-hidden ${dark ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"}`,
    head: `px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3 ${dark ? "border-slate-700" : "border-slate-200"}`,
    strong: dark ? "text-white" : "text-slate-900",
    muted: dark ? "text-slate-400" : "text-slate-600",
    label: `block text-sm font-medium mb-1 ${dark ? "text-slate-200" : "text-slate-700"}`,
    input: `w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 ${dark ? "bg-slate-900 border-slate-600 text-white placeholder-slate-500" : "bg-white border-slate-300 text-slate-900 placeholder-slate-400"}`,
    primary: "inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60",
    secondary: `inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium disabled:opacity-60 ${dark ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`
  };
}

function Message({ dark, error, success }) {
  if (error) {
    return (
      <div role="alert" className={`p-3 rounded-lg border flex items-start gap-2 ${dark ? "bg-red-500/10 border-red-500/30" : "bg-red-50 border-red-200"}`}>
        <AlertCircle className={`w-4 h-4 mt-0.5 shrink-0 ${dark ? "text-red-300" : "text-red-500"}`} />
        <p className={`text-sm ${dark ? "text-red-200" : "text-red-700"}`}>{error}</p>
      </div>
    );
  }
  if (success) {
    return (
      <div role="status" className={`p-3 rounded-lg border flex items-start gap-2 ${dark ? "bg-green-500/10 border-green-500/30" : "bg-green-50 border-green-200"}`}>
        <CheckCircle className={`w-4 h-4 mt-0.5 shrink-0 ${dark ? "text-green-300" : "text-green-600"}`} />
        <p className={`text-sm ${dark ? "text-green-200" : "text-green-700"}`}>{success}</p>
      </div>
    );
  }
  return null;
}

/** Upload / replace / remove one branding image (logo, second logo, signature). */
function ImageSlot({ dark, label, help, url, slot, onUploaded, onRemove, busy, setBusy, setError }) {
  const styles = useCardStyles(dark);
  const inputRef = useRef(null);
  const uploading = busy === slot;

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    if (!IMAGE_ACCEPT.split(",").includes(file.type)) {
      setError("Upload a PNG, JPG, WebP or GIF image.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError("Images can be up to 2 MB.");
      return;
    }
    setBusy(slot);
    try {
      const data = await uploadBrandingImage(slot, file);
      onUploaded(data);
    } catch (err) {
      setError(err.message || "Upload failed.");
    } finally {
      setBusy("");
    }
  };

  return (
    <div className={`rounded-xl border p-3 ${dark ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-slate-50"}`}>
      <p className={`text-sm font-medium ${styles.strong}`}>{label}</p>
      {help && <p className={`text-xs ${styles.muted}`}>{help}</p>}
      <div className="mt-3 flex items-center gap-3">
        <div className={`flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border ${dark ? "border-slate-600 bg-white" : "border-slate-200 bg-white"}`}>
          {url ? <img src={assetUrl(url)} alt={`${label} preview`} className="max-h-full max-w-full object-contain" /> : <ImagePlus className="h-6 w-6 text-slate-400" aria-hidden="true" />}
        </div>
        <div className="flex flex-col gap-2">
          <input ref={inputRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={handleFile} aria-label={`Upload ${label}`} />
          <button type="button" className={styles.secondary} disabled={Boolean(busy)} onClick={() => inputRef.current?.click()}>
            {uploading ? <Loader className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
            {url ? "Replace" : "Upload"}
          </button>
          {url && (
            <button type="button" className={styles.secondary} disabled={Boolean(busy)} onClick={onRemove}>
              <Trash2 className="h-4 w-4" />
              Remove
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function OrganizationSettingsCard({ dark }) {
  const styles = useCardStyles(dark);
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    loadOrganizationSettings()
      .then((data) => { setForm(data.organization); setSaved(data.organization); })
      .catch((err) => setError(err.message || "Failed to load organization settings."));
  }, []);

  const applySaved = (organization) => {
    setSaved(organization);
    // Keep unsaved text edits; take image changes from the server.
    setForm((current) => ({ ...(current || organization), logoUrl: organization.logoUrl, secondaryLogoUrl: organization.secondaryLogoUrl }));
  };

  const isDirty = form && saved && ORGANIZATION_FIELDS.some(({ key }) => (form[key] || "") !== (saved[key] || ""));

  const handleSave = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (!String(form.name || "").trim()) {
      setError("Enter the organization name.");
      return;
    }
    setBusy("save");
    try {
      const changes = ORGANIZATION_FIELDS.reduce((result, { key }) => ({ ...result, [key]: form[key] || "" }), {});
      const data = await saveOrganizationSettings(changes);
      setForm(data.organization);
      setSaved(data.organization);
      setSuccess("Organization details saved. The new name and logo now show across the system.");
    } catch (err) {
      setError(err.message || "Failed to save.");
    } finally {
      setBusy("");
    }
  };

  const removeImage = async (field) => {
    setError("");
    setSuccess("");
    setBusy(field);
    try {
      const data = await saveOrganizationSettings({ [field]: null });
      applySaved(data.organization);
    } catch (err) {
      setError(err.message || "Failed to remove the image.");
    } finally {
      setBusy("");
    }
  };

  return (
    <section className={styles.card} aria-labelledby="organization-settings-heading">
      <div className={styles.head}>
        <div className="flex items-center gap-2">
          <Building2 className="w-5 h-5 text-emerald-600" />
          <div>
            <h2 id="organization-settings-heading" className={`font-semibold ${styles.strong}`}>Organization &amp; Branding</h2>
            <p className={`text-xs ${styles.muted}`}>Admin only · name, contact details and logos used across the system and on payslips.</p>
          </div>
        </div>
      </div>

      {!form ? (
        <div className={`p-6 text-sm ${styles.muted}`}>
          {error ? <Message dark={dark} error={error} /> : <span className="inline-flex items-center gap-2"><Loader className="h-4 w-4 animate-spin" /> Loading…</span>}
        </div>
      ) : (
        <form onSubmit={handleSave} className="p-6 md:p-8 space-y-5" noValidate>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {ORGANIZATION_FIELDS.map((field) => (
              <label key={field.key} className={field.wide ? "md:col-span-2" : ""}>
                <span className={styles.label}>{field.label}{field.required && <span className="text-red-500"> *</span>}</span>
                <input
                  type={field.type || "text"}
                  className={styles.input}
                  value={form[field.key] || ""}
                  placeholder={field.placeholder}
                  maxLength={field.maxLength}
                  onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.value }))}
                />
                {field.help && <span className={`mt-1 block text-xs ${styles.muted}`}>{field.help}</span>}
              </label>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <ImageSlot
              dark={dark}
              label="Main logo"
              help="Sidebar, login page and the left of the payslip header."
              url={form.logoUrl}
              slot="logo"
              busy={busy}
              setBusy={setBusy}
              setError={setError}
              onUploaded={(data) => { applySaved(data.organization); setSuccess("Main logo updated."); }}
              onRemove={() => removeImage("logoUrl")}
            />
            <ImageSlot
              dark={dark}
              label="Second logo (optional)"
              help="Right side of the payslip header, e.g. Bagong Pilipinas."
              url={form.secondaryLogoUrl}
              slot="secondaryLogo"
              busy={busy}
              setBusy={setBusy}
              setError={setError}
              onUploaded={(data) => { applySaved(data.organization); setSuccess("Second logo updated."); }}
              onRemove={() => removeImage("secondaryLogoUrl")}
            />
          </div>
          <p className={`text-xs ${styles.muted}`}>PNG, JPG, WebP or GIF up to 2 MB. A square image with a transparent background looks best.</p>

          <Message dark={dark} error={error} success={success} />

          <div className="flex justify-end">
            <button type="submit" className={styles.primary} disabled={Boolean(busy) || !isDirty}>
              {busy === "save" ? <Loader className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save organization details
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export function PayslipSettingsCard({ dark }) {
  const styles = useCardStyles(dark);
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const toForm = (payslip) => ({
    ...DEFAULT_PAYSLIP_SETTINGS,
    ...payslip,
    peraAmount: String(payslip?.pera?.monthlyAmount ?? DEFAULT_PAYSLIP_SETTINGS.pera.monthlyAmount),
    peraCategories: payslip?.pera?.categories || DEFAULT_PAYSLIP_SETTINGS.pera.categories
  });

  useEffect(() => {
    loadPayslipSettings()
      .then((data) => { setForm(toForm(data.payslip)); setSaved(toForm(data.payslip)); })
      .catch((err) => setError(err.message || "Failed to load payslip settings."));
  }, []);

  const textFields = ["title", "certifiedByName", "certifiedByPosition", "certifiedByLabel"];
  const isDirty = form && saved && (
    textFields.some((key) => (form[key] || "") !== (saved[key] || ""))
    || Number(form.peraAmount) !== Number(saved.peraAmount)
    || [...form.peraCategories].sort().join() !== [...saved.peraCategories].sort().join()
  );
  const peraAmount = Number(form?.peraAmount);
  const peraValid = form && form.peraAmount !== "" && Number.isFinite(peraAmount) && peraAmount >= 0 && peraAmount <= 100000;

  const update = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const toggleCategory = (id) => setForm((current) => ({
    ...current,
    peraCategories: current.peraCategories.includes(id)
      ? current.peraCategories.filter((item) => item !== id)
      : [...current.peraCategories, id]
  }));

  const handleSave = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (!peraValid) {
      setError("Enter a PERA amount from 0 to 100,000.");
      return;
    }
    setBusy("save");
    try {
      const data = await savePayslipSettings({
        title: form.title,
        certifiedByName: form.certifiedByName,
        certifiedByPosition: form.certifiedByPosition,
        certifiedByLabel: form.certifiedByLabel,
        pera: { monthlyAmount: peraAmount, categories: form.peraCategories }
      });
      setForm(toForm(data.payslip));
      setSaved(toForm(data.payslip));
      setSuccess("Payslip settings saved. New PERA amounts apply to payroll prepared from now on; saved payslips keep their amounts.");
    } catch (err) {
      setError(err.message || "Failed to save.");
    } finally {
      setBusy("");
    }
  };

  const applySignature = (payslip) => {
    setSaved((current) => ({ ...(current || toForm(payslip)), signatureUrl: payslip.signatureUrl }));
    setForm((current) => ({ ...(current || toForm(payslip)), signatureUrl: payslip.signatureUrl }));
  };

  const removeSignature = async () => {
    setError("");
    setSuccess("");
    setBusy("signatureUrl");
    try {
      const data = await savePayslipSettings({ signatureUrl: null });
      applySignature(data.payslip);
    } catch (err) {
      setError(err.message || "Failed to remove the signature.");
    } finally {
      setBusy("");
    }
  };

  return (
    <section className={styles.card} aria-labelledby="payslip-settings-heading">
      <div className={styles.head}>
        <div className="flex items-center gap-2">
          <Receipt className="w-5 h-5 text-emerald-600" />
          <div>
            <h2 id="payslip-settings-heading" className={`font-semibold ${styles.strong}`}>Payslip &amp; PERA</h2>
            <p className={`text-xs ${styles.muted}`}>Admin only · certifying officer printed on payslips and the PERA used in payroll.</p>
          </div>
        </div>
      </div>

      {!form ? (
        <div className={`p-6 text-sm ${styles.muted}`}>
          {error ? <Message dark={dark} error={error} /> : <span className="inline-flex items-center gap-2"><Loader className="h-4 w-4 animate-spin" /> Loading…</span>}
        </div>
      ) : (
        <form onSubmit={handleSave} className="p-6 md:p-8 space-y-6" noValidate>
          <fieldset className="space-y-4">
            <legend className={`text-sm font-semibold ${styles.strong}`}>Certifying officer</legend>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label>
                <span className={styles.label}>Name</span>
                <input className={styles.input} value={form.certifiedByName || ""} onChange={update("certifiedByName")} placeholder="e.g. CHRISTIAN I. CABRERA" maxLength={120} />
              </label>
              <label>
                <span className={styles.label}>Position</span>
                <input className={styles.input} value={form.certifiedByPosition || ""} onChange={update("certifiedByPosition")} placeholder="e.g. Administrative Officer IV (HRMO II)" maxLength={150} />
              </label>
              <label>
                <span className={styles.label}>Signature label</span>
                <input className={styles.input} value={form.certifiedByLabel || ""} onChange={update("certifiedByLabel")} placeholder="Certified correct" maxLength={60} />
              </label>
              <label>
                <span className={styles.label}>Payslip title</span>
                <input className={styles.input} value={form.title || ""} onChange={update("title")} placeholder="PAY SLIP" maxLength={40} />
              </label>
            </div>
            <ImageSlot
              dark={dark}
              label="Signature image (optional)"
              help="Printed above the certifying officer's name. Use a PNG with a transparent background."
              url={form.signatureUrl}
              slot="signature"
              busy={busy}
              setBusy={setBusy}
              setError={setError}
              onUploaded={(data) => { applySignature(data.payslip); setSuccess("Signature updated."); }}
              onRemove={removeSignature}
            />
          </fieldset>

          <fieldset className="space-y-3">
            <legend className={`text-sm font-semibold ${styles.strong}`}>PERA (Personnel Economic Relief Allowance)</legend>
            <label className="block max-w-xs">
              <span className={styles.label}>Monthly amount (₱)</span>
              <input
                type="number"
                min="0"
                max="100000"
                step="0.01"
                inputMode="decimal"
                className={styles.input}
                value={form.peraAmount}
                onChange={update("peraAmount")}
                aria-invalid={!peraValid}
              />
              <span className={`mt-1 block text-xs ${styles.muted}`}>
                Paid in full on the monthly payslip{peraValid ? ` (₱${(peraAmount / 2).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} per half when paying semi-monthly)` : ""}. Set to 0 to stop paying PERA.
              </span>
            </label>
            <div>
              <p className={styles.label}>Who receives PERA</p>
              <div className="flex flex-wrap gap-4">
                {EMPLOYEE_CATEGORY_OPTIONS.map((option) => (
                  <label key={option.id} className={`inline-flex items-center gap-2 text-sm ${styles.strong}`}>
                    <input type="checkbox" checked={form.peraCategories.includes(option.id)} onChange={() => toggleCategory(option.id)} />
                    {option.label}
                  </label>
                ))}
              </div>
              <p className={`mt-1 text-xs ${styles.muted}`}>By law PERA is for regular (plantilla) employees; COS and job order workers normally do not receive it.</p>
            </div>
          </fieldset>

          <Message dark={dark} error={error} success={success} />

          <div className="flex justify-end">
            <button type="submit" className={styles.primary} disabled={Boolean(busy) || !isDirty}>
              {busy === "save" ? <Loader className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save payslip settings
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export default function BrandingSettingsCards({ dark }) {
  return (
    <>
      <div id="organization" className="scroll-mt-24"><OrganizationSettingsCard dark={dark} /></div>
      <div id="payslip-settings" className="scroll-mt-24"><PayslipSettingsCard dark={dark} /></div>
    </>
  );
}
