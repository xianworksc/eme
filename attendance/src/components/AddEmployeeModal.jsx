import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, CheckCircle2, Loader, Upload, UserPlus, X } from "lucide-react";
import TemporaryPasswordCard from "./TemporaryPasswordCard";
import {
  CATEGORY_OPTIONS,
  OFFICE_OPTIONS,
  ROLE_OPTIONS,
  createEmployeeAccount,
  fetchEmployeeFormOptions,
  officeLabel
} from "../utils/employeeAccounts";

const SALARY_GRADES = Array.from({ length: 33 }, (_, index) => index + 1);
const stepCountFor = (grade) => (Number(grade) === 33 ? 2 : 8);

const emptyForm = (lockedOffice) => ({
  name: "",
  biometricId: "",
  email: "",
  office: lockedOffice || "",
  category: "regular",
  position: "",
  contactNumber: "",
  salaryGrade: "",
  salaryStep: "1",
  role: "staff"
});

/**
 * "Add employee" for admin/HR. One submit creates the employee record and
 * their login account; the generated temporary password is shown once.
 */
export default function AddEmployeeModal({ API, isDarkMode, onClose, onCreated }) {
  const [options, setOptions] = useState(null);
  const [form, setForm] = useState(() => emptyForm(null));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [created, setCreated] = useState(null);
  const firstFieldRef = useRef(null);

  useEffect(() => {
    let active = true;
    fetchEmployeeFormOptions(API)
      .then((data) => {
        if (!active) return;
        setOptions(data);
        if (data.lockedOffice) setForm((current) => ({ ...current, office: data.lockedOffice }));
      })
      .catch(() => active && setOptions({ lockedOffice: null, roles: ["staff"], emailDomain: null }));
    return () => {
      active = false;
    };
  }, [API]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, saving]);

  useEffect(() => {
    firstFieldRef.current?.focus();
  }, [created]);

  const roleOptions = useMemo(
    () => ROLE_OPTIONS.filter((role) => (options?.roles || ["staff"]).includes(role.value)),
    [options]
  );

  const update = (field) => (event) => {
    const value = event.target.value;
    setForm((current) => {
      const next = { ...current, [field]: value };
      if (field === "salaryGrade" && Number(current.salaryStep) > stepCountFor(value)) next.salaryStep = "1";
      if (field === "category" && value === "job_order") next.salaryGrade = "";
      return next;
    });
    if (fieldError === field) setFieldError("");
  };

  const suggestedEmail = useMemo(() => {
    if (!options?.emailDomain || !form.name.trim()) return "";
    const parts = form.name.trim().split(/\s+/).filter((part) => !/^[A-Za-z]\.?$/.test(part));
    const slug = (value) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
    const local = [slug(parts[0] || ""), parts.length > 1 ? slug(parts[parts.length - 1]) : ""].filter(Boolean).join(".");
    return local ? `${local}@${options.emailDomain}` : "";
  }, [form.name, options]);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setFieldError("");
    setSaving(true);

    try {
      const payload = {
        ...form,
        email: form.email.trim() || suggestedEmail,
        salaryGrade: form.category === "job_order" ? "" : form.salaryGrade,
        salaryStep: form.salaryGrade ? form.salaryStep : ""
      };
      const result = await createEmployeeAccount(API, payload);
      setCreated(result);
      onCreated?.(result);
    } catch (err) {
      setError(err.message);
      if (err.data?.field) setFieldError(err.data.field);
    } finally {
      setSaving(false);
    }
  };

  const addAnother = () => {
    setCreated(null);
    setError("");
    setForm(emptyForm(options?.lockedOffice));
  };

  const panel = isDarkMode ? "border-slate-700 bg-slate-800 text-slate-100" : "border-slate-200 bg-white text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const fieldClass = (name) => `w-full rounded-lg border px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-500 disabled:opacity-70 ${
    isDarkMode ? "bg-slate-900 text-slate-100" : "bg-white text-slate-900"
  } ${fieldError === name ? "border-red-500" : isDarkMode ? "border-slate-600" : "border-slate-300"}`;
  const labelClass = "mb-1.5 block text-sm font-medium";
  const required = <span className="text-red-500" aria-hidden="true"> *</span>;
  const secondaryButton = `inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`;
  const primaryButton = "inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60";
  const isJobOrder = form.category === "job_order";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving && !created) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-employee-title"
        className={`w-full max-w-2xl max-h-[calc(100vh-2rem)] overflow-y-auto rounded-2xl border shadow-2xl ${panel}`}
      >
        <div className={`flex items-start justify-between gap-4 border-b px-5 py-4 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isDarkMode ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-600"}`}>
              {created ? <CheckCircle2 className="h-5 w-5" /> : <UserPlus className="h-5 w-5" />}
            </span>
            <div className="min-w-0">
              <h2 id="add-employee-title" className="text-lg font-semibold">{created ? "Employee added" : "Add employee"}</h2>
              <p className={`text-sm ${muted}`}>
                {created
                  ? "The employee record and login account are ready."
                  : "Creates the employee record and their login account in one step."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className={`rounded-lg border p-1.5 ${isDarkMode ? "border-slate-600 text-slate-300 hover:bg-slate-700" : "border-slate-300 text-slate-600 hover:bg-slate-100"}`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {created ? (
          <div className="space-y-4 px-5 py-5">
            <div className={`rounded-xl border p-4 ${isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-slate-50"}`}>
              <p className="text-base font-semibold">{created.employee.CompleteName}</p>
              <p className={`text-sm ${muted}`}>
                ID {created.employee.employeeBiometricId} · {officeLabel(created.employee.office)} · {CATEGORY_OPTIONS.find((item) => item.value === created.employee.employeeCategory)?.label}
                {created.employee.position ? ` · ${created.employee.position}` : ""}
              </p>
            </div>
            <TemporaryPasswordCard email={created.employee.email} password={created.temporaryPassword} isDarkMode={isDarkMode} />
            <p className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${isDarkMode ? "border-amber-500/30 bg-amber-500/10 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              Copy the password now. It is not shown again. Ask the employee to change it in Settings after signing in. You can issue a new one from Accounts &amp; Access.
            </p>
            {created.warnings?.length > 0 && (
              <ul className={`list-inside list-disc text-sm ${muted}`}>
                {created.warnings.map((warning) => <li key={warning}>{warning}</li>)}
              </ul>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button type="button" ref={firstFieldRef} className={secondaryButton} onClick={addAnother}>
                <UserPlus className="h-4 w-4" />
                Add another
              </button>
              <button type="button" className={primaryButton} onClick={onClose}>Done</button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-5 px-5 py-5" noValidate>
            {error && (
              <div className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`} role="alert">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                {error}
              </div>
            )}

            <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <legend className={`mb-2 text-xs font-semibold uppercase tracking-wider ${muted}`}>Employee</legend>
              <label className="block sm:col-span-2">
                <span className={labelClass}>Full name{required}</span>
                <input ref={firstFieldRef} className={fieldClass("name")} value={form.name} onChange={update("name")} placeholder="e.g. Juan P. Dela Cruz" required autoComplete="off" />
              </label>
              <label className="block">
                <span className={labelClass}>Employee ID (biometric){required}</span>
                <input className={`${fieldClass("biometricId")} font-mono`} value={form.biometricId} onChange={update("biometricId")} placeholder="Same ID as the biometric device" required autoComplete="off" />
              </label>
              <label className="block">
                <span className={labelClass}>Office{required}</span>
                <select className={fieldClass("office")} value={form.office} onChange={update("office")} disabled={Boolean(options?.lockedOffice)} required>
                  <option value="">Select office…</option>
                  {OFFICE_OPTIONS.map((office) => <option key={office.value} value={office.value}>{office.label}</option>)}
                </select>
                {options?.lockedOffice && <span className={`mt-1 block text-xs ${muted}`}>HR adds employees to their own office.</span>}
              </label>
              <label className="block">
                <span className={labelClass}>Category{required}</span>
                <select className={fieldClass("category")} value={form.category} onChange={update("category")}>
                  {CATEGORY_OPTIONS.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}
                </select>
              </label>
              <label className="block">
                <span className={labelClass}>Position</span>
                <input className={fieldClass("position")} value={form.position} onChange={update("position")} placeholder="e.g. Administrative Aide IV" />
              </label>
              <label className="block">
                <span className={labelClass}>Salary grade</span>
                <select className={fieldClass("salaryGrade")} value={form.salaryGrade} onChange={update("salaryGrade")} disabled={isJobOrder}>
                  <option value="">{isJobOrder ? "Not used for Job Order" : "Set later"}</option>
                  {SALARY_GRADES.map((grade) => <option key={grade} value={grade}>SG {grade}</option>)}
                </select>
              </label>
              <label className="block">
                <span className={labelClass}>Step</span>
                <select className={fieldClass("salaryStep")} value={form.salaryStep} onChange={update("salaryStep")} disabled={!form.salaryGrade || isJobOrder}>
                  {Array.from({ length: stepCountFor(form.salaryGrade) }, (_, index) => index + 1).map((step) => (
                    <option key={step} value={step}>Step {step}</option>
                  ))}
                </select>
              </label>
            </fieldset>

            <hr className={isDarkMode ? "border-slate-700" : "border-slate-200"} />

            <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <legend className={`mb-2 text-xs font-semibold uppercase tracking-wider ${muted}`}>Login account</legend>
              <label className="block">
                <span className={labelClass}>Email (username){required}</span>
                <input
                  type="email"
                  className={fieldClass("email")}
                  value={form.email}
                  onChange={update("email")}
                  placeholder={suggestedEmail || (options?.emailDomain ? `name@${options.emailDomain}` : "name@example.gov.ph")}
                  autoComplete="off"
                />
                {!form.email && suggestedEmail && (
                  <span className={`mt-1 block text-xs ${muted}`}>Leave blank to use <strong>{suggestedEmail}</strong></span>
                )}
              </label>
              <label className="block">
                <span className={labelClass}>Access role</span>
                <select className={fieldClass("role")} value={form.role} onChange={update("role")} disabled={roleOptions.length <= 1}>
                  {roleOptions.map((role) => <option key={role.value} value={role.value}>{role.label}: {role.hint}</option>)}
                </select>
              </label>
              <label className="block">
                <span className={labelClass}>Contact number</span>
                <input className={fieldClass("contactNumber")} value={form.contactNumber} onChange={update("contactNumber")} placeholder="09XX XXX XXXX" inputMode="tel" />
              </label>
              <p className={`self-end rounded-lg border px-3 py-2 text-xs ${isDarkMode ? "border-slate-700 bg-slate-900/50 text-slate-300" : "border-slate-200 bg-slate-50 text-slate-600"}`}>
                A temporary password is generated and the account is verified, so the employee can sign in right away.
              </p>
            </fieldset>

            <div className={`flex flex-wrap items-center justify-between gap-3 border-t pt-4 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
              <Link to="/employees/import" onClick={onClose} className={`inline-flex items-center gap-1.5 text-sm font-medium ${isDarkMode ? "text-emerald-300" : "text-emerald-700"} hover:underline`}>
                <Upload className="h-4 w-4" />
                Adding many? Use batch upload
              </Link>
              <div className="flex gap-2">
                <button type="button" className={secondaryButton} onClick={onClose} disabled={saving}>Cancel</button>
                <button type="submit" className={primaryButton} disabled={saving || !options}>
                  {saving ? <Loader className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
                  Add employee
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
