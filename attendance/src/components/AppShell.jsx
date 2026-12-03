import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { LogOut, Menu, Moon, Sun, X } from "lucide-react";
import SidebarBranding from "./SidebarBranding";
import { getSidebarNavigation } from "./sidebarNavigation";
import { clearAuthSession, getAuthUserFromToken } from "../utils/authSession";

/**
 * Shared page chrome: sidebar navigation (desktop + mobile drawer), page
 * header with title/icon, dark-mode toggle and optional header actions.
 * Uses the `ui-*` hook classes so the AdminLTE theme can restyle it.
 */
export default function AppShell({
  isDarkMode,
  onToggleDarkMode,
  title,
  subtitle,
  icon: Icon,
  headerActions,
  children,
  overlay
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const role = getAuthUserFromToken()?.role || "admin";
  const navItems = getSidebarNavigation(role);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const strong = isDarkMode ? "text-white" : "text-slate-900";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const cardClass = isDarkMode ? "border-slate-700 bg-slate-800" : "border-slate-200 bg-white";
  const headerButtonClass = `inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200 hover:bg-slate-600" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"}`;
  const brandHeaderClass = `px-5 py-6 border-b ${isDarkMode ? "border-slate-800 bg-gradient-to-br from-green-950 to-slate-900" : "border-slate-200 bg-gradient-to-br from-green-50 via-white to-amber-50"}`;

  const handleLogout = () => {
    clearAuthSession();
    navigate("/");
  };

  const renderNav = (onNavigate) => (
    <nav className="ui-nav space-y-2">
      {navItems.map((item) => {
        const NavIcon = item.icon;
        const isActive = location.pathname === item.to;

        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            className={`ui-nav-link ${isActive ? "is-active" : ""} group flex items-center gap-3 rounded-xl border px-3 py-3 transition-all ${
              isActive
                ? "border-green-600 bg-green-600 text-white shadow-lg shadow-green-600/20"
                : isDarkMode
                  ? "border-slate-800 bg-slate-800/40 text-slate-200 hover:border-slate-700 hover:bg-slate-800"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:border-green-200 hover:bg-green-50"
            }`}
          >
            <span className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
              isActive ? "bg-white/20" : isDarkMode ? "bg-slate-700 text-slate-200" : "bg-white text-slate-600 group-hover:bg-green-100"
            }`}>
              <NavIcon className="w-4 h-4" />
            </span>
            <span className="text-sm font-medium">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  const logoutButton = (
    <button
      type="button"
      onClick={handleLogout}
      className="w-full mt-4 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-medium transition-colors"
    >
      <LogOut className="w-4 h-4" />
      Logout
    </button>
  );

  return (
    <div className={`ui-shell ${isDarkMode ? "ui-dark" : ""} min-h-screen p-3 md:p-4 ${isDarkMode ? "bg-slate-950" : "bg-slate-100"}`}>
      {isSidebarOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setIsSidebarOpen(false)}></div>
          <aside className={`ui-sidebar absolute left-0 top-0 h-full w-80 overflow-y-auto border-r shadow-2xl ${isDarkMode ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"}`}>
            <div className={brandHeaderClass}>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1"><SidebarBranding dark={isDarkMode} /></div>
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(false)}
                  aria-label="Close navigation"
                  className={`rounded-lg border p-1.5 ${isDarkMode ? "border-slate-600 text-slate-200" : "border-slate-300 text-slate-700"}`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="p-4">
              {renderNav(() => setIsSidebarOpen(false))}
              {logoutButton}
            </div>
          </aside>
        </div>
      )}

      <div className="ui-layout max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-[288px_minmax(0,1fr)] gap-4 items-start">
        <aside className={`ui-sidebar sticky top-4 hidden h-[calc(100vh-2rem)] max-h-[calc(100vh-2rem)] self-start overflow-y-auto rounded-3xl border shadow-sm md:block ${isDarkMode ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"}`}>
          <div className={brandHeaderClass}>
            <SidebarBranding dark={isDarkMode} />
          </div>
          <div className="p-4">
            {renderNav()}
            {logoutButton}
          </div>
        </aside>

        <main className={`ui-main min-w-0 rounded-2xl border shadow-sm overflow-hidden ${cardClass}`}>
          <div className={`flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 md:px-6 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                aria-label="Open navigation menu"
                className={`inline-flex items-center justify-center rounded-lg border p-2 md:hidden ${isDarkMode ? "border-slate-600 bg-slate-700 text-slate-200" : "border-slate-300 bg-white text-slate-700"}`}
              >
                <Menu className="w-4 h-4" />
              </button>
              {Icon && (
                <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${isDarkMode ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-600"}`}>
                  <Icon className="h-5 w-5" />
                </div>
              )}
              <div>
                <h1 className={`text-xl md:text-2xl font-bold ${strong}`}>{title}</h1>
                {subtitle && <p className={`text-sm ${muted}`}>{subtitle}</p>}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {headerActions}
              <button type="button" onClick={onToggleDarkMode} className={headerButtonClass}>
                {isDarkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                {isDarkMode ? "Light" : "Dark"}
              </button>
            </div>
          </div>

          {children}
        </main>
      </div>

      {overlay}
    </div>
  );
}

