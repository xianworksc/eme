import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, CheckCircle, Eye, Loader, Palette, RotateCcw, Save } from "lucide-react";
import {
  UI_THEMES,
  UI_THEME_ADMINLTE,
  getCachedUiTheme,
  normalizeUiTheme,
  onUiThemeChange,
  saveSystemUiTheme
} from "../utils/uiTheme";

// Small, hard-coded (inline-styled) previews so they always look the same no
// matter which theme is currently active.
function DefaultThemePreview() {
  return (
    <div
      aria-hidden="true"
      style={{
        display: "flex",
        gap: 6,
        height: 112,
        padding: 8,
        borderRadius: 12,
        background: "linear-gradient(135deg, #ecfdf5 0%, #ffffff 55%, #fffbeb 100%)"
      }}
    >
      <div style={{ width: "32%", borderRadius: 10, background: "#ffffff", border: "1px solid #e2e8f0", padding: 6, display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ width: 14, height: 14, borderRadius: 999, border: "2px solid #059669", alignSelf: "center" }} />
        <div style={{ height: 14, borderRadius: 6, background: "linear-gradient(90deg, #059669, #0f766e)" }} />
        <div style={{ height: 7, borderRadius: 4, background: "#16a34a" }} />
        <div style={{ height: 7, borderRadius: 4, background: "#f1f5f9", border: "1px solid #e2e8f0" }} />
        <div style={{ height: 7, borderRadius: 4, background: "#f1f5f9", border: "1px solid #e2e8f0" }} />
      </div>
      <div style={{ flex: 1, borderRadius: 10, background: "rgba(255,255,255,0.85)", border: "1px solid #e2e8f0", padding: 6, display: "flex", flexDirection: "column", gap: 5 }}>
        <div style={{ height: 8, width: "45%", borderRadius: 4, background: "#cbd5e1" }} />
        <div style={{ display: "flex", gap: 4 }}>
          <div style={{ flex: 1, height: 22, borderRadius: 8, background: "#ecfdf5", border: "1px solid #d1fae5" }} />
          <div style={{ flex: 1, height: 22, borderRadius: 8, background: "#fffbeb", border: "1px solid #fef3c7" }} />
          <div style={{ flex: 1, height: 22, borderRadius: 8, background: "#fef2f2", border: "1px solid #fee2e2" }} />
        </div>
        <div style={{ flex: 1, borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0" }} />
      </div>
    </div>
  );
}

function AdminLtePreview() {
  return (
    <div
      aria-hidden="true"
      style={{ display: "flex", height: 112, borderRadius: 4, overflow: "hidden", background: "#f4f6f9", border: "1px solid #dee2e6" }}
    >
      <div style={{ width: "30%", background: "#343a40", padding: 6, display: "flex", flexDirection: "column", gap: 4, boxShadow: "0 4px 10px rgba(0,0,0,0.25)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 4, paddingBottom: 4, borderBottom: "1px solid #4b545c" }}>
          <div style={{ width: 10, height: 10, borderRadius: 999, background: "#ffffff" }} />
          <div style={{ height: 5, flex: 1, borderRadius: 2, background: "#c2c7d0" }} />
        </div>
        <div style={{ height: 9, borderRadius: 2, background: "#007bff" }} />
        <div style={{ height: 5, width: "80%", borderRadius: 2, background: "#6c757d" }} />
        <div style={{ height: 5, width: "70%", borderRadius: 2, background: "#6c757d" }} />
        <div style={{ height: 5, width: "75%", borderRadius: 2, background: "#6c757d" }} />
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
        <div style={{ height: 14, background: "#ffffff", borderBottom: "1px solid #dee2e6" }} />
        <div style={{ flex: 1, padding: 6, display: "flex", flexDirection: "column", gap: 5 }}>
          <div style={{ display: "flex", gap: 4 }}>
            <div style={{ flex: 1, height: 22, borderRadius: 3, background: "#17a2b8" }} />
            <div style={{ flex: 1, height: 22, borderRadius: 3, background: "#28a745" }} />
            <div style={{ flex: 1, height: 22, borderRadius: 3, background: "#ffc107" }} />
            <div style={{ flex: 1, height: 22, borderRadius: 3, background: "#dc3545" }} />
          </div>
          <div style={{ flex: 1, borderRadius: 3, background: "#ffffff", boxShadow: "0 0 1px rgba(0,0,0,0.125), 0 1px 3px rgba(0,0,0,0.2)" }} />
        </div>
      </div>
    </div>
  );
}

const previewTheme = (theme) => {
  document.documentElement.dataset.uiTheme = normalizeUiTheme(theme);
};

export default function ThemeSettingsCard({ dark = false, token }) {
  const [savedTheme, setSavedTheme] = useState(() => getCachedUiTheme());
  const [selectedTheme, setSelectedTheme] = useState(() => getCachedUiTheme());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const savedThemeRef = useRef(savedTheme);
  const selectedThemeRef = useRef(selectedTheme);

  useEffect(() => {
    savedThemeRef.current = savedTheme;
    selectedThemeRef.current = selectedTheme;
  }, [savedTheme, selectedTheme]);

  // Keep in sync with the server value (fetched on app start) / other saves.
  // A selection the admin is currently previewing is left alone.
  useEffect(() => {
    return onUiThemeChange((theme) => {
      const wasPreviewing = selectedThemeRef.current !== savedThemeRef.current;
      setSavedTheme(theme);

      if (wasPreviewing) {
        previewTheme(selectedThemeRef.current);
      } else {
        setSelectedTheme(theme);
      }
    });
  }, []);

  // Leaving the page without saving drops the live preview.
  useEffect(() => {
    return () => previewTheme(getCachedUiTheme());
  }, []);

  const isDirty = selectedTheme !== savedTheme;

  const handleSelect = (theme) => {
    setError("");
    setSuccess("");
    setSelectedTheme(theme);
    previewTheme(theme);
  };

  const handleReset = () => {
    setError("");
    setSuccess("");
    setSelectedTheme(savedTheme);
    previewTheme(savedTheme);
  };

  const handleSave = async () => {
    setError("");
    setSuccess("");
    setSaving(true);

    try {
      const theme = await saveSystemUiTheme(selectedTheme, token);
      setSavedTheme(theme);
      setSelectedTheme(theme);
      const label = UI_THEMES.find((item) => item.id === theme)?.label || theme;
      setSuccess(`${label} is now active for all users.`);
    } catch (err) {
      setError(err.message || "Failed to update theme.");
    } finally {
      setSaving(false);
    }
  };

  const strong = dark ? "text-white" : "text-slate-900";
  const muted = dark ? "text-slate-400" : "text-slate-600";

  return (
    <section
      className={`rounded-2xl border shadow-xl overflow-hidden ${dark ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"}`}
      aria-labelledby="system-theme-heading"
    >
      <div className={`px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3 ${dark ? "border-slate-700" : "border-slate-200"}`}>
        <div className="flex items-center gap-2">
          <Palette className="w-5 h-5 text-emerald-600" />
          <div>
            <h2 id="system-theme-heading" className={`font-semibold ${strong}`}>System Theme</h2>
            <p className={`text-xs ${muted}`}>Admin only · applies to every user, including the login page.</p>
          </div>
        </div>

        <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${dark ? "border-slate-600 bg-slate-700 text-slate-200" : "border-slate-200 bg-slate-100 text-slate-700"}`}>
          Active: {UI_THEMES.find((item) => item.id === savedTheme)?.label}
        </span>
      </div>

      <div className="p-6 md:p-8 space-y-5">
        <div role="radiogroup" aria-label="System theme" className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {UI_THEMES.map((theme) => {
            const isSelected = selectedTheme === theme.id;
            const isActive = savedTheme === theme.id;

            return (
              <button
                key={theme.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleSelect(theme.id)}
                className={`group relative text-left rounded-xl border-2 p-3 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                  isSelected
                    ? "border-emerald-600 shadow-lg shadow-emerald-600/10"
                    : dark
                      ? "border-slate-700 hover:border-slate-500"
                      : "border-slate-200 hover:border-slate-300"
                } ${dark ? "bg-slate-900/40" : "bg-slate-50"}`}
              >
                {theme.id === UI_THEME_ADMINLTE ? <AdminLtePreview /> : <DefaultThemePreview />}

                <div className="mt-3 flex items-start gap-3">
                  <span
                    className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                      isSelected ? "border-emerald-600 bg-emerald-600 text-white" : dark ? "border-slate-500" : "border-slate-300"
                    }`}
                  >
                    {isSelected && <Check className="h-3 w-3" />}
                  </span>
                  <div className="min-w-0">
                    <p className={`flex flex-wrap items-center gap-2 font-semibold ${strong}`}>
                      {theme.label}
                      {isActive && (
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${dark ? "bg-green-500/15 text-green-300" : "bg-green-100 text-green-700"}`}>
                          Current
                        </span>
                      )}
                    </p>
                    <p className={`mt-0.5 text-sm ${muted}`}>{theme.description}</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {isDirty && !error && (
          <div className={`p-3 rounded-lg border flex items-start gap-2 ${dark ? "bg-amber-500/10 border-amber-500/30" : "bg-amber-50 border-amber-200"}`}>
            <Eye className={`w-4 h-4 mt-0.5 ${dark ? "text-amber-300" : "text-amber-600"}`} />
            <p className={`text-sm ${dark ? "text-amber-100" : "text-amber-800"}`}>
              You are previewing this theme. Save it to apply it for everyone, or revert to keep the current theme.
            </p>
          </div>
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

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleReset}
            disabled={!isDirty || saving}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
              dark ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"
            }`}
          >
            <RotateCcw className="w-4 h-4" />
            Revert
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!isDirty || saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? <Loader className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Theme
          </button>
        </div>
      </div>
    </section>
  );
}
