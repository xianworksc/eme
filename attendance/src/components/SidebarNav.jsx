import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown, ShieldCheck } from "lucide-react";
import { ROLE_LABELS, getSidebarSections, isNavGroupActive, isNavItemActive } from "./sidebarNavigation";
import { getAuthUserFromToken } from "../utils/authSession";

const OPEN_GROUPS_KEY = "sidebarOpenGroups";

const readOpenGroups = () => {
  try {
    return JSON.parse(localStorage.getItem(OPEN_GROUPS_KEY) || "{}") || {};
  } catch {
    return {};
  }
};

/**
 * The sidebar menu used by every page: grouped links with section headings
 * and collapsible sub-menus (e.g. Employees → Directory / Accounts & Access /
 * Batch Upload). Keeps the `ui-nav` / `ui-nav-link` / `is-active` hook
 * classes so the AdminLTE theme can restyle it, plus `ui-nav-heading`,
 * `ui-nav-tree` and `ui-nav-sublink` for headings and sub-menus.
 */
export default function SidebarNav({ isDarkMode = false, onNavigate, role: roleProp, showRole = true, className = "" }) {
  const location = useLocation();
  const role = String(roleProp || getAuthUserFromToken()?.role || "staff").toLowerCase();
  const sections = getSidebarSections(role);
  const [openGroups, setOpenGroups] = useState(readOpenGroups);

  // A group holding the current page starts expanded (it can still be
  // collapsed for this page); other groups remember the user's last choice.
  const [collapsedCurrent, setCollapsedCurrent] = useState({});

  const toggleGroup = (key, isOpen, isCurrent) => {
    if (isCurrent) {
      setCollapsedCurrent((current) => ({ ...current, [key]: isOpen }));
      return;
    }

    setOpenGroups((current) => {
      const next = { ...current, [key]: !isOpen };
      try {
        localStorage.setItem(OPEN_GROUPS_KEY, JSON.stringify(next));
      } catch {
        // Storage may be unavailable (private mode); the menu still works.
      }
      return next;
    });
  };

  const headingClass = `ui-nav-heading px-3 pb-1 pt-2.5 text-[10px] font-semibold uppercase tracking-[0.18em] ${isDarkMode ? "text-slate-500" : "text-slate-400"}`;

  const linkClass = (active) => `ui-nav-link ${active ? "is-active" : ""} group flex w-full items-center gap-2.5 rounded-xl border px-2 py-1.5 text-left text-sm font-medium transition-colors ${
    active
      ? "border-green-600 bg-green-600 text-white shadow-md shadow-green-600/20"
      : isDarkMode
        ? "border-transparent text-slate-200 hover:border-slate-700 hover:bg-slate-800"
        : "border-transparent text-slate-700 hover:border-green-200 hover:bg-green-50"
  }`;

  const iconClass = (active) => `inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
    active
      ? "bg-white/20"
      : isDarkMode
        ? "bg-slate-800 text-slate-300"
        : "bg-slate-100 text-slate-600 group-hover:bg-green-100"
  }`;

  const renderGroup = (item) => {
    const Icon = item.icon;
    const groupActive = isNavGroupActive(location.pathname, item);
    const open = groupActive ? !collapsedCurrent[item.to] : openGroups[item.to] === true;
    const panelId = `nav-group-${item.to.replace(/[^a-z0-9]+/gi, "-")}`;

    return (
      <li key={item.to} className={`ui-nav-tree ${open ? "is-open" : ""}`}>
        <button
          type="button"
          onClick={() => toggleGroup(item.to, open, groupActive)}
          aria-expanded={open}
          aria-controls={panelId}
          className={groupActive
            ? `ui-nav-link ui-nav-toggle is-current group flex w-full items-center gap-2.5 rounded-xl border border-transparent px-2 py-1.5 text-left text-sm font-semibold transition-colors ${isDarkMode ? "text-white hover:bg-slate-800" : "text-green-800 hover:bg-green-50"}`
            : `${linkClass(false)} ui-nav-toggle`}
        >
          <span
            className={groupActive
              ? `inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${isDarkMode ? "bg-green-600/25 text-green-300" : "bg-green-100 text-green-700"}`
              : iconClass(false)}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="flex-1 truncate">{item.label}</span>
          <ChevronDown className={`ui-nav-chevron h-4 w-4 shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
        <ul id={panelId} hidden={!open} className={`ui-nav-submenu mt-0.5 space-y-0.5 border-l pl-3 ml-5 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
          {item.children.map((child) => {
            const active = isNavItemActive(location.pathname, child.to, child.exact);
            return (
              <li key={child.to}>
                <Link
                  to={child.to}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={`${linkClass(active)} ui-nav-sublink py-1.5 pl-3`}
                >
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? "bg-white" : isDarkMode ? "bg-slate-500" : "bg-slate-300"}`} aria-hidden="true"></span>
                  <span className="truncate">{child.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </li>
    );
  };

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
              if (item.children) return renderGroup(item);

              const Icon = item.icon;
              const active = isNavItemActive(location.pathname, item.to);
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={linkClass(active)}
                  >
                    <span className={iconClass(active)}>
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
