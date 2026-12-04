import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { CameraOff, LoaderCircle, RefreshCw, ScanFace } from "lucide-react";
import { captureFaceDescriptor, describeCameraError, loadFaceApi, quickDetect } from "../../utils/faceApi";

/**
 * Selfie camera with an oval guide and live "face found" feedback.
 * Parent components call `ref.current.capture()` to get a face descriptor.
 */
const FaceScanner = forwardRef(function FaceScanner({ isDarkMode, active = true, highlight = null, size = "md" }, ref) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [phase, setPhase] = useState("loading"); // loading | camera | ready | error
  const [error, setError] = useState("");
  const [guide, setGuide] = useState({ count: 0, box: null });
  const [retryKey, setRetryKey] = useState(0);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    if (!active) {
      stopCamera();
      return undefined;
    }

    let cancelled = false;

    (async () => {
      setError("");
      setPhase("loading");
      try {
        await loadFaceApi();
      } catch {
        if (!cancelled) {
          setError("Unable to load the face recognition models. Check your connection and try again.");
          setPhase("error");
        }
        return;
      }

      if (cancelled) return;
      setPhase("camera");

      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("unsupported");
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }
        setPhase("ready");
      } catch (cameraError) {
        if (!cancelled) {
          setError(describeCameraError(cameraError));
          setPhase("error");
        }
      }
    })();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [active, retryKey, stopCamera]);

  // Live guidance loop (lightweight detector only).
  useEffect(() => {
    if (phase !== "ready") return undefined;
    let cancelled = false;
    let timer;

    const tick = async () => {
      try {
        const result = await quickDetect(videoRef.current);
        if (!cancelled) setGuide(result);
      } catch {
        // ignore transient detection errors
      }
      if (!cancelled) timer = setTimeout(tick, 350);
    };

    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [phase]);

  useImperativeHandle(ref, () => ({
    isReady: () => phase === "ready",
    capture: (options) => captureFaceDescriptor(videoRef.current, options)
  }), [phase]);

  const faceFound = guide.count === 1;
  const ringColor = highlight === "success"
    ? "border-emerald-400"
    : highlight === "error"
      ? "border-red-500"
      : faceFound ? "border-emerald-400" : guide.count > 1 ? "border-amber-400" : "border-white/70";
  const hint = guide.count > 1
    ? "Only one face, please"
    : faceFound ? "Face detected" : "Position your face inside the oval";
  const maxWidth = size === "lg" ? "max-w-xl" : size === "sm" ? "max-w-xs" : "max-w-md";

  return (
    <div className={`relative mx-auto w-full ${maxWidth} overflow-hidden rounded-2xl border ${isDarkMode ? "border-slate-700 bg-slate-950" : "border-slate-200 bg-slate-900"}`}>
      <div className="relative aspect-[4/3] w-full">
        <video
          ref={videoRef}
          className={`absolute inset-0 h-full w-full -scale-x-100 object-cover transition-opacity ${phase === "ready" ? "opacity-100" : "opacity-0"}`}
          playsInline
          muted
        />

        {phase === "ready" && (
          <>
            {/* Dim everything outside the oval guide */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                className={`h-[78%] aspect-[3/4] rounded-[50%] border-4 transition-colors duration-200 ${ringColor}`}
                style={{ boxShadow: "0 0 0 9999px rgba(2, 6, 23, 0.45)" }}
              />
            </div>
            <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium backdrop-blur ${faceFound ? "bg-emerald-500/80 text-white" : guide.count > 1 ? "bg-amber-500/90 text-white" : "bg-slate-900/70 text-slate-100"}`}>
                <ScanFace className="h-3.5 w-3.5" />
                {hint}
              </span>
            </div>
          </>
        )}

        {(phase === "loading" || phase === "camera") && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-slate-200">
            <LoaderCircle className="h-8 w-8 animate-spin" />
            <p className="text-sm">{phase === "loading" ? "Loading face recognition…" : "Starting camera…"}</p>
          </div>
        )}

        {phase === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-slate-200">
            <CameraOff className="h-8 w-8 text-red-400" />
            <p className="text-sm">{error}</p>
            <button
              type="button"
              onClick={() => setRetryKey((key) => key + 1)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-500 px-3 py-1.5 text-sm hover:bg-slate-800"
            >
              <RefreshCw className="h-4 w-4" /> Try again
            </button>
          </div>
        )}
      </div>
    </div>
  );
});

export default FaceScanner;
