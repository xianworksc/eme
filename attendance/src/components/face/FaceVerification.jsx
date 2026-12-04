import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, LoaderCircle, Lock, ScanFace, XCircle } from "lucide-react";
import FaceScanner from "./FaceScanner";

const formatClock = (value) => {
  if (!value) return "";
  const [hour, minute] = String(value).split(":").map(Number);
  const suffix = hour >= 12 ? "PM" : "AM";
  return `${((hour + 11) % 12) + 1}:${String(minute).padStart(2, "0")} ${suffix}`;
};

/**
 * Face attendance with a limited number of attempts. Each failed comparison
 * uses one attempt (enforced by the server); after the last one the user sees
 * a "failed / locked" state. Captures where no face was found never count.
 *
 * `onVerify(descriptor)` must resolve to `{ ok, status, data }` from the API.
 */
export default function FaceVerification({
  isDarkMode,
  attemptsRemaining: initialRemaining = 3,
  maxAttempts = 3,
  locked: initialLocked = false,
  onVerify,
  onResult,
  onDone,
  doneLabel = "Done",
  scannerSize = "md",
  lockedHint = "Please contact HR or the administrator to unlock your face attendance."
}) {
  const scannerRef = useRef(null);
  const [phase, setPhase] = useState(initialLocked ? "locked" : "idle"); // idle | scanning | verifying | success | info | locked
  const [remaining, setRemaining] = useState(initialRemaining);
  const [message, setMessage] = useState(null); // { tone, text }
  const [punch, setPunch] = useState(null);
  const [highlight, setHighlight] = useState(null);

  // Follow fresh server state from the parent (e.g. after HR unlocks).
  const [syncedProps, setSyncedProps] = useState({ remaining: initialRemaining, locked: initialLocked });
  if (syncedProps.remaining !== initialRemaining || syncedProps.locked !== initialLocked) {
    setSyncedProps({ remaining: initialRemaining, locked: initialLocked });
    setRemaining(initialRemaining);
    if (initialLocked) setPhase("locked");
    else if (phase === "locked") setPhase("idle");
  }

  useEffect(() => {
    if (!highlight) return undefined;
    const timer = setTimeout(() => setHighlight(null), 1500);
    return () => clearTimeout(timer);
  }, [highlight]);

  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const used = Math.max(0, maxAttempts - remaining);

  const scan = async () => {
    if (!scannerRef.current?.isReady()) {
      setMessage({ tone: "warn", text: "Camera is not ready yet." });
      return;
    }

    setMessage(null);
    setPhase("scanning");

    let descriptor;
    try {
      ({ descriptor } = await scannerRef.current.capture({ frames: 3 }));
    } catch (captureError) {
      // Not counted as an attempt — nothing was compared.
      setMessage({ tone: "warn", text: `${captureError.message} (This did not use an attempt.)` });
      setPhase("idle");
      return;
    }

    setPhase("verifying");
    let response;
    try {
      response = await onVerify(descriptor);
    } catch {
      setMessage({ tone: "warn", text: "Connection error. Please try again. (This did not use an attempt.)" });
      setPhase("idle");
      return;
    }

    const { ok, status, data = {} } = response || {};
    onResult?.(data);
    if (typeof data.attemptsRemaining === "number") setRemaining(data.attemptsRemaining);

    if (data.locked) {
      setHighlight("error");
      setMessage({ tone: "error", text: data.message });
      setPhase("locked");
      return;
    }

    if (ok && data.matched && data.punch) {
      setHighlight("success");
      setPunch(data.punch);
      setPhase("success");
      return;
    }

    if (data.matched) {
      setHighlight("success");
      setMessage({ tone: "info", text: data.message });
      setPhase("info");
      return;
    }

    if (status === 200 && data.matched === false) {
      setHighlight("error");
      setMessage({ tone: "error", text: data.message || "Face not recognized." });
      setPhase("idle");
      return;
    }

    setMessage({ tone: "warn", text: data.message || "Unable to verify your face right now." });
    setPhase("idle");
  };

  const restart = () => {
    setMessage(null);
    setPunch(null);
    setPhase("idle");
    onDone?.();
  };

  const attemptDots = (
    <div className="flex items-center justify-center gap-2" aria-label={`${remaining} of ${maxAttempts} attempts remaining`}>
      {Array.from({ length: maxAttempts }, (_, index) => {
        const isUsed = index < used;
        return (
          <span
            key={index}
            className={`flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-xs font-bold ring-1 ring-inset ${
              isUsed
                ? "bg-red-500 text-white ring-red-500"
                : isDarkMode ? "bg-slate-800 text-slate-200 ring-slate-600" : "bg-white text-slate-700 ring-slate-300"
            }`}
          >
            {isUsed ? <XCircle className="h-4 w-4" /> : index + 1}
          </span>
        );
      })}
      <span className={`ml-1 text-xs ${muted}`}>{remaining} of {maxAttempts} attempts left</span>
    </div>
  );

  if (phase === "locked") {
    return (
      <div className={`rounded-2xl border p-6 text-center ${isDarkMode ? "border-red-500/40 bg-red-500/10" : "border-red-200 bg-red-50"}`} role="alert">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-500 text-white">
          <Lock className="h-7 w-7" />
        </div>
        <p className={`mt-3 text-lg font-bold ${isDarkMode ? "text-red-200" : "text-red-700"}`}>Face verification failed</p>
        <p className={`mt-1 text-sm ${isDarkMode ? "text-red-200/80" : "text-red-700/90"}`}>
          {message?.text || `All ${maxAttempts} attempts were used. Face attendance is locked for today.`}
        </p>
        <p className={`mt-2 text-xs ${muted}`}>{lockedHint}</p>
        <div className="mt-4">{attemptDots}</div>
        {onDone && (
          <button type="button" onClick={onDone} className={`mt-4 rounded-xl border px-4 py-2 text-sm font-medium ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-800" : "border-slate-300 text-slate-700 hover:bg-white"}`}>
            {doneLabel}
          </button>
        )}
      </div>
    );
  }

  if (phase === "success" && punch) {
    return (
      <div className={`rounded-2xl border p-6 text-center ${isDarkMode ? "border-emerald-500/40 bg-emerald-500/10" : "border-emerald-200 bg-emerald-50"}`} role="status">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white">
          <CheckCircle2 className="h-8 w-8" />
        </div>
        <p className={`mt-3 text-lg font-bold ${isDarkMode ? "text-emerald-200" : "text-emerald-800"}`}>Attendance recorded</p>
        <p className={`mt-1 text-3xl font-bold tabular-nums ${strong}`}>{formatClock(punch.time)}</p>
        <p className={`mt-1 text-sm ${muted}`}>{punch.label} · {punch.date}</p>
        <button type="button" onClick={restart} className="mt-5 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700">
          {doneLabel}
        </button>
      </div>
    );
  }

  const busy = phase === "scanning" || phase === "verifying";

  return (
    <div className="space-y-4">
      <FaceScanner ref={scannerRef} isDarkMode={isDarkMode} active={phase !== "info"} highlight={highlight} size={scannerSize} />

      {attemptDots}

      {message && (
        <div
          className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${
            message.tone === "error"
              ? isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"
              : message.tone === "info"
                ? isDarkMode ? "border-sky-500/30 bg-sky-500/10 text-sky-200" : "border-sky-200 bg-sky-50 text-sky-800"
                : isDarkMode ? "border-amber-500/30 bg-amber-500/10 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-800"
          }`}
          role={message.tone === "error" ? "alert" : "status"}
        >
          {message.tone === "error" ? <XCircle className="mt-0.5 h-4 w-4 shrink-0" /> : message.tone === "info" ? <Info className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
          {message.text}
        </div>
      )}

      <div className="flex justify-center gap-2">
        {phase === "info" ? (
          <button type="button" onClick={restart} className="rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700">
            {doneLabel}
          </button>
        ) : (
          <button
            type="button"
            onClick={scan}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-base font-semibold text-white shadow-lg shadow-emerald-900/10 hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <ScanFace className="h-5 w-5" />}
            {phase === "scanning" ? "Scanning face…" : phase === "verifying" ? "Verifying…" : used > 0 ? "Try again" : "Scan my face"}
          </button>
        )}
      </div>
    </div>
  );
}
