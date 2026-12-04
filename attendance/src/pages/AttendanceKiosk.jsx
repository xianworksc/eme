import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Fingerprint, LoaderCircle, Moon, ScanFace, Sun, UserX } from "lucide-react";
import FaceVerification from "../components/face/FaceVerification";
import { faceApiRequest } from "../utils/faceAttendanceApi";

const IDLE_RESET_MS = 60_000;

/**
 * Shared attendance terminal. An employee types their employee/biometric ID,
 * then the camera verifies their face (3 attempts) and records the punch.
 */
export default function AttendanceKiosk() {
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");
    if (savedTheme) return savedTheme === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [clock, setClock] = useState(() => new Date());
  const [employeeId, setEmployeeId] = useState("");
  const [employee, setEmployee] = useState(null); // lookup response
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef(null);
  const idleTimer = useRef(null);

  useEffect(() => { localStorage.setItem("theme", isDarkMode ? "dark" : "light"); }, [isDarkMode]);
  useEffect(() => {
    const timer = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const reset = () => {
    setEmployee(null);
    setEmployeeId("");
    setError("");
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  // Return to the ID screen if a session is left open.
  useEffect(() => {
    clearTimeout(idleTimer.current);
    if (employee) idleTimer.current = setTimeout(reset, IDLE_RESET_MS);
    return () => clearTimeout(idleTimer.current);
  }, [employee]);

  const lookup = async (event) => {
    event.preventDefault();
    const id = employeeId.trim();
    if (!id) {
      setError("Enter your employee ID.");
      return;
    }

    setLooking(true);
    setError("");
    try {
      const { ok, data } = await faceApiRequest("/kiosk/lookup", { method: "POST", auth: false, body: { employeeBiometricId: id } });
      if (!ok) throw new Error(data.message || "Employee ID not found.");
      setEmployee({ ...data, employeeBiometricId: id });
    } catch (lookupError) {
      setError(lookupError.message);
    } finally {
      setLooking(false);
    }
  };

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";

  return (
    <div className={`ui-auth ${isDarkMode ? "ui-dark" : ""} min-h-screen p-4 transition-colors ${isDarkMode ? "bg-gradient-to-br from-slate-950 via-emerald-950 to-slate-900" : "bg-gradient-to-br from-slate-50 via-emerald-50 to-white"}`}>
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
        <Link to="/" className={`inline-flex items-center gap-2 text-sm font-medium ${isDarkMode ? "text-slate-300 hover:text-white" : "text-slate-600 hover:text-slate-900"}`}>
          <ArrowLeft className="h-4 w-4" /> Sign in
        </Link>
        <button
          type="button"
          onClick={() => setIsDarkMode((prev) => !prev)}
          className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${isDarkMode ? "border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
        >
          {isDarkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          {isDarkMode ? "Light" : "Dark"}
        </button>
      </div>

      <div className="mx-auto mt-6 max-w-5xl text-center">
        <div className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${isDarkMode ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-600 text-white"}`}>
          <ScanFace className="h-7 w-7" />
        </div>
        <h1 className={`mt-3 text-2xl font-bold md:text-3xl ${strong}`}>Face Attendance Kiosk</h1>
        <p className={`mt-1 text-5xl font-bold tabular-nums md:text-6xl ${strong}`}>
          {clock.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" })}
        </p>
        <p className={`mt-1 ${muted}`}>{clock.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</p>
      </div>

      <div className={`mx-auto mt-6 max-w-xl rounded-3xl border p-6 shadow-2xl backdrop-blur-xl ${isDarkMode ? "border-slate-700 bg-slate-900/70" : "border-slate-200 bg-white/90"}`}>
        {!employee ? (
          <form onSubmit={lookup} className="space-y-4">
            <div>
              <label htmlFor="kiosk-employee-id" className={`mb-2 block text-sm font-medium ${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>Employee / Biometric ID</label>
              <div className="relative">
                <Fingerprint className={`pointer-events-none absolute left-3 top-3.5 h-5 w-5 ${muted}`} />
                <input
                  id="kiosk-employee-id"
                  ref={inputRef}
                  autoFocus
                  autoComplete="off"
                  inputMode="text"
                  value={employeeId}
                  onChange={(event) => setEmployeeId(event.target.value)}
                  placeholder="e.g. 1024"
                  className={`w-full rounded-xl border py-3 pl-10 pr-4 text-lg focus:border-transparent focus:outline-none focus:ring-2 focus:ring-emerald-500 ${isDarkMode ? "border-slate-600 bg-slate-800 text-white placeholder-slate-500" : "border-slate-300 bg-slate-50 text-slate-900 placeholder-slate-400"}`}
                />
              </div>
            </div>
            {error && <p className={`text-sm ${isDarkMode ? "text-red-300" : "text-red-600"}`} role="alert">{error}</p>}
            <button
              type="submit"
              disabled={looking}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-green-600 px-4 py-3 font-semibold text-white hover:from-emerald-700 hover:to-green-700 disabled:opacity-60"
            >
              {looking ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <ScanFace className="h-5 w-5" />}
              {looking ? "Checking…" : "Continue to face scan"}
            </button>
            <p className={`text-center text-xs ${muted}`}>
              Not registered yet? <Link to="/signup" className="font-medium text-emerald-500 hover:text-emerald-400">Create an account with your face</Link>
            </p>
          </form>
        ) : !employee.registered ? (
          <div className="py-6 text-center">
            <UserX className={`mx-auto h-10 w-10 ${isDarkMode ? "text-amber-300" : "text-amber-600"}`} />
            <p className={`mt-3 font-semibold ${strong}`}>Hi {employee.employee?.firstName}, your face is not registered yet.</p>
            <p className={`mt-1 text-sm ${muted}`}>Sign in to your account and open Face Attendance to register your face first.</p>
            <button type="button" onClick={reset} className="mt-5 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700">Back</button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-center">
              <p className={`text-lg font-semibold ${strong}`}>Hi {employee.employee?.firstName}!</p>
              <p className={`text-sm ${muted}`}>Look at the camera and press “Scan my face”.</p>
            </div>
            <FaceVerification
              isDarkMode={isDarkMode}
              attemptsRemaining={employee.attemptsRemaining}
              maxAttempts={employee.maxAttempts}
              locked={employee.locked}
              onVerify={(descriptor) => faceApiRequest("/kiosk/verify", {
                method: "POST",
                auth: false,
                body: { employeeBiometricId: employee.employeeBiometricId, descriptor }
              })}
              onResult={(data) => {
                // Finished sessions (recorded or locked) clear quickly for the next person.
                clearTimeout(idleTimer.current);
                idleTimer.current = setTimeout(reset, data.matched || data.locked ? 8000 : IDLE_RESET_MS);
              }}
              onDone={reset}
              doneLabel="Next employee"
              lockedHint="Please see HR or the administrator to unlock your face attendance."
            />
            <button type="button" onClick={reset} className={`w-full text-center text-sm ${muted} hover:underline`}>Not you? Cancel</button>
          </div>
        )}
      </div>
    </div>
  );
}
