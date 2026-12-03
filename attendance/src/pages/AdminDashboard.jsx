import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LogOut, Menu, Settings, Sun, Moon, UserCircle, X } from "lucide-react";
import PageSkeleton from "../components/PageSkeleton";
import SidebarBranding from "../components/SidebarBranding";
import SidebarNav from "../components/SidebarNav";
import { clearAuthSession } from "../utils/authSession";
import { getNetworkBasedSkeletonDelay } from "../utils/networkSkeleton";

const DashboardAnalytics = lazy(() => import("../components/dashboard/DashboardAnalytics"));

export default function AdminDashboard() {
  const navigate = useNavigate();
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");

    if (savedTheme) {
      return savedTheme === "dark";
    }

    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  useEffect(() => {
    const delay = getNetworkBasedSkeletonDelay();
    const timer = setTimeout(() => {
      setPageLoading(false);
    }, delay);

    return () => clearTimeout(timer);
  }, []);

  const handleLogout = () => {
    clearAuthSession();
    navigate("/");
  };

  if (pageLoading) {
    return <PageSkeleton dark={isDarkMode} type="dashboard" />;
  }

  const shellClass = isDarkMode
    ? "bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.16),_transparent_28%),radial-gradient(circle_at_top_right,_rgba(250,204,21,0.12),_transparent_24%),linear-gradient(180deg,#020617_0%,#0f172a_100%)]"
    : "bg-[radial-gradient(circle_at_top_left,_rgba(16,185,129,0.14),_transparent_28%),radial-gradient(circle_at_bottom_right,_rgba(251,191,36,0.18),_transparent_24%),linear-gradient(180deg,#f8fafc_0%,#eef2ff_100%)]";
  const panelClass = isDarkMode ? "bg-slate-800/80 border-slate-700" : "bg-white/80 border-slate-200";
  const surfaceClass = isDarkMode ? "bg-slate-900/90 border-slate-700/80" : "bg-white/80 border-white/70";
  const strongClass = isDarkMode ? "text-white" : "text-slate-900";
  const mutedClass = isDarkMode ? "text-slate-400" : "text-slate-600";
  const sidebarShellClass = isDarkMode
    ? "bg-[linear-gradient(180deg,rgba(15,23,42,0.96)_0%,rgba(15,23,42,0.88)_100%)]"
    : "bg-[linear-gradient(180deg,rgba(255,255,255,0.95)_0%,rgba(248,250,252,0.9)_100%)]";
  const logoutClass = isDarkMode
    ? "bg-slate-950/80 text-white hover:bg-slate-900 border-slate-800"
    : "bg-slate-900 text-white hover:bg-slate-800 border-slate-900";

  return (
    <div className={`ui-shell ${isDarkMode ? "ui-dark" : ""} relative min-h-screen overflow-hidden p-3 md:p-4 transition-colors duration-300 ${shellClass}`}>
      <div className={`pointer-events-none absolute -left-24 top-8 h-72 w-72 rounded-full blur-3xl ${isDarkMode ? "bg-emerald-500/10" : "bg-emerald-300/20"}`}></div>
      <div className={`pointer-events-none absolute -right-24 bottom-8 h-72 w-72 rounded-full blur-3xl ${isDarkMode ? "bg-amber-500/10" : "bg-amber-300/20"}`}></div>

      {isSidebarOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setIsSidebarOpen(false)}></div>

          <aside className={`ui-sidebar absolute left-0 top-0 h-full w-80 border-r shadow-2xl overflow-y-auto backdrop-blur-xl ${panelClass} ${sidebarShellClass}`}>
            <div className="flex h-full flex-col p-5">
              <div className="mb-4"><SidebarBranding dark={isDarkMode} accent="emerald" /></div>
              <div className="mb-2 flex items-center justify-between">
                <p className={`text-xs font-semibold uppercase tracking-[0.2em] ${mutedClass}`}>Menu</p>
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(false)}
                  aria-label="Close menu"
                  className={`rounded-lg border p-1.5 transition-colors ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <SidebarNav isDarkMode={isDarkMode} onNavigate={() => setIsSidebarOpen(false)} className="flex-1" />

              <div className={`mt-2 border-t pt-2 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
              <button
                type="button"
                onClick={handleLogout}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all ${logoutClass}`}
              >
                <LogOut className="w-4 h-4" />
                Logout
              </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      <div className="ui-layout relative z-10 mx-auto grid max-w-7xl grid-cols-1 gap-4 md:grid-cols-[288px_minmax(0,1fr)]">
        <aside className={`ui-sidebar sticky top-4 hidden h-[calc(100vh-2rem)] max-h-[calc(100vh-2rem)] flex-col overflow-y-auto rounded-[2rem] border shadow-2xl backdrop-blur-xl md:flex ${panelClass} ${sidebarShellClass}`}>
          <div className="flex min-h-full flex-1 flex-col p-4">
            <div className="mb-2"><SidebarBranding dark={isDarkMode} accent="emerald" /></div>
            <SidebarNav isDarkMode={isDarkMode} className="flex-1" />

            <div className={`mt-2 border-t pt-2 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
            <button
              type="button"
              onClick={handleLogout}
              className={`inline-flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all ${logoutClass}`}
            >
              <LogOut className="w-4 h-4" />
              Logout
            </button>
            </div>
          </div>
        </aside>

        <main className={`ui-main overflow-hidden rounded-[1.75rem] border shadow-2xl backdrop-blur-xl ${surfaceClass}`}>
          <div className={`relative flex items-center justify-between border-b px-5 py-4 md:px-6 ${isDarkMode ? "border-slate-700 bg-slate-900/50" : "border-slate-200 bg-white/60"}`}>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                className={`inline-flex items-center justify-center rounded-lg border p-2 md:hidden ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200" : "border-slate-300 bg-white text-slate-700"}`}
              >
                <Menu className="w-4 h-4" />
              </button>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-emerald-500">HRMO</p>
                <p className={`text-base font-semibold ${strongClass}`}>Admin Panel</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsDarkMode((prev) => !prev)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200 hover:bg-slate-600" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
              >
                {isDarkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                {isDarkMode ? "Light" : "Dark"}
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowUserMenu((prev) => !prev)}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200 hover:bg-slate-600" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`}
                >
                  <UserCircle className="w-4 h-4" />
                  User
                </button>

                {showUserMenu && (
                  <div className={`absolute right-0 z-20 mt-2 w-48 overflow-hidden rounded-xl border shadow-2xl backdrop-blur-xl ${isDarkMode ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-white"}`}>
                    <Link
                      to="/settings"
                      className={`inline-flex w-full items-center gap-2 px-4 py-2 text-sm transition-colors ${isDarkMode ? "text-slate-200 hover:bg-slate-700" : "text-slate-700 hover:bg-slate-100"}`}
                    >
                      <Settings className="w-4 h-4" />
                      Settings
                    </Link>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className={`inline-flex w-full items-center gap-2 px-4 py-2 text-sm transition-colors ${isDarkMode ? "text-red-300 hover:bg-slate-700" : "text-red-600 hover:bg-slate-100"}`}
                    >
                      <LogOut className="w-4 h-4" />
                      Logout
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="p-4 md:p-6">
            <Suspense fallback={<div className={`h-96 animate-pulse rounded-[1.35rem] ${isDarkMode ? "bg-slate-800" : "bg-slate-200/70"}`} />}>
              <DashboardAnalytics isDarkMode={isDarkMode} />
            </Suspense>
          </div>
        </main>
      </div>
    </div>
  );
}
