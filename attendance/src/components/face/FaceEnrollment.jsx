import { useRef, useState } from "react";
import { AlertCircle, Camera, CheckCircle2, LoaderCircle, RotateCcw } from "lucide-react";
import FaceScanner from "./FaceScanner";
import { CLIENT_SAMPLE_CONSISTENCY, ENROLL_SAMPLE_COUNT, euclideanDistance } from "../../utils/faceApi";

const PROMPTS = [
  "Look straight at the camera",
  "Tilt your head slightly to the left",
  "Tilt your head slightly to the right",
  "Look straight again",
  "Smile naturally"
];

/**
 * Captures ENROLL_SAMPLE_COUNT face samples for registration and hands the
 * descriptors to `onComplete`. `onReset` fires when the user retakes.
 */
export default function FaceEnrollment({ isDarkMode, onComplete, onReset, samples = ENROLL_SAMPLE_COUNT }) {
  const scannerRef = useRef(null);
  const [captures, setCaptures] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cameraOn, setCameraOn] = useState(false);

  const done = captures.length >= samples;
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const strong = isDarkMode ? "text-white" : "text-slate-900";

  const reset = () => {
    setCaptures([]);
    setError("");
    setCameraOn(true);
    onReset?.();
  };

  const captureSample = async () => {
    if (!scannerRef.current?.isReady()) {
      setError("Camera is not ready yet.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const sample = await scannerRef.current.capture({ frames: 3 });

      // Every sample must look like the first one (same person, clear shot).
      const inconsistent = captures.some((existing) => euclideanDistance(existing.descriptor, sample.descriptor) > CLIENT_SAMPLE_CONSISTENCY);
      if (inconsistent) {
        setError("This capture doesn't match the previous ones. Make sure only you are in the frame, then retake.");
        return;
      }

      const next = [...captures, sample];
      setCaptures(next);

      if (next.length >= samples) {
        setCameraOn(false);
        onComplete?.(next.map((item) => item.descriptor), next[0].snapshot);
      }
    } catch (captureError) {
      setError(captureError.message || "Unable to capture your face. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!cameraOn && !done) {
    return (
      <div className={`rounded-2xl border border-dashed p-5 text-center ${isDarkMode ? "border-slate-600 bg-slate-800/40" : "border-slate-300 bg-slate-50"}`}>
        <Camera className={`mx-auto h-8 w-8 ${isDarkMode ? "text-emerald-300" : "text-emerald-600"}`} />
        <p className={`mt-2 text-sm font-semibold ${strong}`}>Register your face</p>
        <p className={`mt-1 text-xs ${muted}`}>
          We will take {samples} quick photos of your face. Use good lighting, remove sunglasses or masks, and keep only your face in view.
        </p>
        <button
          type="button"
          onClick={() => setCameraOn(true)}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          <Camera className="h-4 w-4" /> Open camera
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {!done && <FaceScanner ref={scannerRef} isDarkMode={isDarkMode} active={cameraOn} size="sm" />}

      <div className="flex items-center justify-center gap-2">
        {Array.from({ length: samples }, (_, index) => {
          const capture = captures[index];
          return (
            <div
              key={index}
              className={`relative h-16 w-16 overflow-hidden rounded-xl border-2 ${capture ? "border-emerald-500" : isDarkMode ? "border-slate-600 bg-slate-800" : "border-slate-300 bg-slate-100"}`}
            >
              {capture ? (
                <>
                  <img src={capture.snapshot} alt={`Face sample ${index + 1}`} className="h-full w-full object-cover" />
                  <CheckCircle2 className="absolute right-0.5 top-0.5 h-4 w-4 rounded-full bg-white text-emerald-600" />
                </>
              ) : (
                <span className={`flex h-full w-full items-center justify-center text-xs ${muted}`}>{index + 1}</span>
              )}
            </div>
          );
        })}
      </div>

      {error && (
        <div className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${isDarkMode ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-red-200 bg-red-50 text-red-700"}`} role="alert">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {done ? (
        <div className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm ${isDarkMode ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
          <span className="inline-flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Face captured ({samples} samples)</span>
          <button type="button" onClick={reset} className="inline-flex items-center gap-1 text-xs font-semibold underline-offset-2 hover:underline">
            <RotateCcw className="h-3.5 w-3.5" /> Retake
          </button>
        </div>
      ) : (
        <div className="text-center">
          <p className={`text-sm font-medium ${strong}`}>
            Photo {captures.length + 1} of {samples}: {PROMPTS[captures.length] || PROMPTS[0]}
          </p>
          <div className="mt-3 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={captureSample}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
              {busy ? "Capturing…" : "Capture"}
            </button>
            {captures.length > 0 && (
              <button
                type="button"
                onClick={reset}
                disabled={busy}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}
              >
                <RotateCcw className="h-4 w-4" /> Start over
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
