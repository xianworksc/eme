import { Link, useLocation } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { ROLE_LABELS, getSidebarSections, isNavItemActive } from "./sidebarNavigation";
import { getAuthUserFromToken } from "../utils/authSession";

/**
 * The sidebar menu used by every page: grouped links with section headings.
 * Keeps the `ui-nav` / `ui-nav-link` / `is-active` hook classes so the
 * AdminLTE theme can restyle it, and adds `ui-nav-heading` for headings.
 */
export default function SidebarNav({ isDarkMode = false, onNavigate, role: roleProp, showRole = true, className = "" }) {
  const location = useLocation();
  const role = String(roleProp || getAuthUserFromToken()?.role || "staff").toLowerCase();
  const sections = getSidebarSections(role);

  const headingClass = `ui-nav-heading px-3 pb-1 pt-2.5 text-[10px] font-semibold uppercase tracking-[0.18em] ${isDarkMode ? "text-slate-500" : "text-slate-400"}`;

  return (
    <nav className={`ui-nav ${className}`} aria-label="Main navigation">
      {showRole && (
        <div
          className={`ui-nav-role mb-1 flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium ${isDarkMode ? "bg-slate-800/70 text-slate-300" : "bg-slate-100 text-slate-600"}`}
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-500" aria-hidden="true" />
          <span className="truncate">Signed in as <strong className={isDarkMode ? "text-white" : "text-slate-800"}>{ROLE_LABELS[role] || "Staff"}</strong></span>
        </div>
      )}

      {sections.map((section) => (
        <div key={section.id} className="ui-nav-group" role="group" aria-label={section.label || "Overview"}>
          {section.label && <p className={headingClass}>{section.label}</p>}
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const Icon = item.icon;
              const active = isNavItemActive(location.pathname, item.to);
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={`ui-nav-link ${active ? "is-active" : ""} group flex items-center gap-2.5 rounded-xl border px-2 py-1.5 text-sm font-medium transition-colors ${
                      active
                        ? "border-green-600 bg-green-600 text-white shadow-md shadow-green-600/20"
                        : isDarkMode
                          ? "border-transparent text-slate-200 hover:border-slate-700 hover:bg-slate-800"
                          : "border-transparent text-slate-700 hover:border-green-200 hover:bg-green-50"
                    }`}
                  >
                    <span
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                        active
                          ? "bg-white/20"
                          : isDarkMode
                            ? "bg-slate-800 text-slate-300"
                            : "bg-slate-100 text-slate-600 group-hover:bg-green-100"
                      }`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
