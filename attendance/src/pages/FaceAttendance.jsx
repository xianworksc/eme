import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, CheckCircle2, Clock3, LoaderCircle, RefreshCw, ScanFace, ShieldCheck, XCircle } from "lucide-react";
import AppShell from "../components/AppShell";
import FaceEnrollment from "../components/face/FaceEnrollment";
import FaceVerification from "../components/face/FaceVerification";
import { getAuthToken } from "../utils/authSession";
import { SLOT_LABELS, faceApiRequest, formatClock12 } from "../utils/faceAttendanceApi";

const RESULT_STYLE = {
  success: { icon: CheckCircle2, light: "text-emerald-600", dark: "text-emerald-300", label: "Recognized" },
  failed: { icon: XCircle, light: "text-red-600", dark: "text-red-300", label: "Not recognized" },
  reset: { icon: RefreshCw, light: "text-sky-600", dark: "text-sky-300", label: "Attempts reset by HR" }
};

/** Logged-in employee: register face (if needed) and record attendance by face. */
export default function FaceAttendance() {
  const navigate = useNavigate();
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");
    if (savedTheme) return savedTheme === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [enrollDescriptors, setEnrollDescriptors] = useState(null);
  const [saving, setSaving] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  // Keep the success card on screen even if that punch was the day's last one.
  const [showingResult, setShowingResult] = useState(false);

  useEffect(() => { localStorage.setItem("theme", isDarkMode ? "dark" : "light"); }, [isDarkMode]);
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    if (!getAuthToken()) {
      navigate("/");
      return;
    }
    setError("");
    try {
      const { ok, status: httpStatus, data } = await faceApiRequest("/me");
      if (httpStatus === 401 || httpStatus === 403) {
        navigate("/");
        return;
      }
      if (!ok) throw new Error(data.message || "Unable to load face attendance.");
      setStatus(data);
    } catch (loadError) {
      setError(loadError.message || "Unable to load face attendance.");
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => { load(); }, [load]);

  const saveEnrollment = async () => {
    if (!enrollDescriptors) return;
    setSaving(true);
    setError("");
    try {
      const { ok, data } = await faceApiRequest("/me/enroll", { method: "POST", body: { descriptors: enrollDescriptors } });
      if (!ok) throw new Error(data.message || "Unable to register your face.");
      setNotice("Your face is registered. You can now record attendance with your face.");
      setEnrollDescriptors(null);
      await load();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  };

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const panel = isDarkMode ? "border-slate-700 bg-slate-900/40" : "border-slate-200 bg-slate-50";

  return (
    <AppShell
      isDarkMode={isDarkMode}
      onToggleDarkMode={() => setIsDarkMode((prev) => !prev)}
      title="Face Attendance"
      subtitle="Record your time in and time out by recognizing your face."
      icon={ScanFace}
      headerActions={(
        <button
          type="button"
          onClick={load}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200 hover:bg-slate-600" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
        >
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      )}
    >
      <div className="space-y-5 p-5 md:p-6">
        {error && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`} role="alert">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </div>
        )}
        {notice && (
          <div className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`} role="status">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {notice}
          </div>
        )}

        {loading ? (
          <div className={`flex items-center justify-center gap-2 py-20 ${muted}`}>
            <LoaderCircle className="h-5 w-5 animate-spin" /> Loading…
          </div>
        ) : status && !status.registered ? (
          <section className={`mx-auto max-w-lg rounded-2xl border p-5 ${panel}`}>
            <div className="mb-4 flex items-start gap-3">
              <ShieldCheck className={`mt-0.5 h-5 w-5 ${isDarkMode ? "text-emerald-300" : "text-emerald-600"}`} />
              <div>
                <p className={`font-semibold ${strong}`}>Register your face first</p>
                <p className={`text-sm ${muted}`}>Your account does not have a registered face yet. This is a one-time setup — after this you can record attendance with your face.</p>
              </div>
            </div>
            <FaceEnrollment
              isDarkMode={isDarkMode}
              onComplete={(descriptors) => setEnrollDescriptors(descriptors)}
              onReset={() => setEnrollDescriptors(null)}
            />
            {enrollDescriptors && (
              <button
                type="button"
                onClick={saveEnrollment}
                disabled={saving}
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}
                {saving ? "Saving…" : "Save face registration"}
              </button>
            )}
          </section>
        ) : status ? (
          <section className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <div className={`rounded-2xl border p-5 ${panel}`}>
              {!status.hasBiometricId ? (
                <p className={`text-sm ${isDarkMode ? "text-amber-200" : "text-amber-800"}`}>
                  Your account has no employee/biometric ID yet, so attendance cannot be recorded. Please ask HR to assign one.
                </p>
              ) : status.punchesRemaining === 0 && !showingResult ? (
                <div className="py-10 text-center">
                  <CheckCircle2 className={`mx-auto h-10 w-10 ${isDarkMode ? "text-emerald-300" : "text-emerald-600"}`} />
                  <p className={`mt-2 font-semibold ${strong}`}>All time entries for today are recorded.</p>
                  <p className={`text-sm ${muted}`}>See you tomorrow!</p>
                </div>
              ) : (
                <FaceVerification
                  isDarkMode={isDarkMode}
                  attemptsRemaining={status.attemptsRemaining}
                  maxAttempts={status.maxAttempts}
                  locked={status.locked}
                  onVerify={(descriptor) => faceApiRequest("/me/verify", { method: "POST", body: { descriptor } })}
                  onResult={(data) => {
                    if (data.matched && data.punch) setShowingResult(true);
                    load();
                  }}
                  onDone={() => setShowingResult(false)}
                  doneLabel="Done"
                />
              )}
            </div>

            <div className="space-y-4">
              <div className={`rounded-2xl border p-5 ${panel}`}>
                <p className={`text-xs font-semibold uppercase tracking-wide ${muted}`}>Today</p>
                <p className={`mt-1 text-3xl font-bold tabular-nums ${strong}`}>
                  {clock.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}
                </p>
                <p className={`text-sm ${muted}`}>{clock.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</p>
                <dl className="mt-4 grid grid-cols-2 gap-2">
                  {Object.entries(SLOT_LABELS).map(([key, label]) => (
                    <div key={key} className={`rounded-xl border p-3 ${isDarkMode ? "border-slate-700" : "border-slate-200 bg-white"}`}>
                      <dt className={`text-xs ${muted}`}>{label}</dt>
                      <dd className={`text-base font-semibold tabular-nums ${status.slots?.[key] ? strong : muted}`}>{formatClock12(status.slots?.[key])}</dd>
                    </div>
                  ))}
                </dl>
                <p className={`mt-3 text-xs ${muted}`}>
                  Face registered {status.registeredAt ? `on ${new Date(status.registeredAt).toLocaleDateString()}` : ""}. You have {status.maxAttempts} attempts per day; after {status.maxAttempts} failed scans, face attendance is locked until HR resets it.
                </p>
              </div>

              <div className={`rounded-2xl border p-5 ${panel}`}>
                <p className={`flex items-center gap-2 text-sm font-semibold ${strong}`}><Clock3 className="h-4 w-4" /> Today's scans</p>
                {(status.history || []).length === 0 ? (
                  <p className={`mt-2 text-sm ${muted}`}>No scans yet today.</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {status.history.map((item) => {
                      const style = RESULT_STYLE[item.result] || RESULT_STYLE.failed;
                      const Icon = style.icon;
                      return (
                        <li key={item.id} className="flex items-center justify-between gap-3 text-sm">
                          <span className={`inline-flex items-center gap-2 ${isDarkMode ? style.dark : style.light}`}>
                            <Icon className="h-4 w-4" />
                            {item.punchSlot ? SLOT_LABELS[item.punchSlot] : item.reason || style.label}
                          </span>
                          <span className={`tabular-nums ${muted}`}>{formatClock12(item.attemptTime)}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </section>
        ) : null}
      </div>
    </AppShell>
  );
}
