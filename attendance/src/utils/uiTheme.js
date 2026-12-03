// System-wide UI theme (set by an admin in Settings and stored on the server).
//
//   "default"  – the original Tailwind look of the system
//   "adminlte" – an AdminLTE-style look (dark sidebar, white top bar,
//                flat cards, AdminLTE colour palette and Source Sans font)
//
// The active theme is written to <html data-ui-theme="..."> and cached in
// localStorage so the page renders with the right theme before the API answers.

export const UI_THEME_DEFAULT = "default";
export const UI_THEME_ADMINLTE = "adminlte";

export const UI_THEMES = [
  {
    id: UI_THEME_DEFAULT,
    label: "Default Theme",
    description: "The original look: soft gradients, rounded cards and emerald accents."
  },
  {
    id: UI_THEME_ADMINLTE,
    label: "AdminLTE Theme",
    description: "Classic AdminLTE dashboard: dark sidebar, white navbar, flat cards and blue accents."
  }
];

const STORAGE_KEY = "uiTheme";
const CHANGE_EVENT = "ui-theme-changed";

export const normalizeUiTheme = (value) => {
  const theme = String(value || "").trim().toLowerCase();
  return UI_THEMES.some((item) => item.id === theme) ? theme : UI_THEME_DEFAULT;
};

export const getCachedUiTheme = () => {
  try {
    return normalizeUiTheme(localStorage.getItem(STORAGE_KEY));
  } catch {
    return UI_THEME_DEFAULT;
  }
};

export const applyUiTheme = (value) => {
  const theme = normalizeUiTheme(value);

  if (typeof document !== "undefined") {
    document.documentElement.dataset.uiTheme = theme;
  }

  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Storage may be unavailable (private mode); the attribute is enough.
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT, { detail: { theme } }));
  }

  return theme;
};

export const onUiThemeChange = (callback) => {
  const handler = (event) => callback(normalizeUiTheme(event.detail?.theme));
  window.addEventListener(CHANGE_EVENT, handler);
  return () => window.removeEventListener(CHANGE_EVENT, handler);
};

const apiBase = () => import.meta.env.VITE_API_URL || "";

/** Loads the system theme from the server and applies it. */
export const fetchSystemUiTheme = async () => {
  try {
    const res = await fetch(`${apiBase()}/api/settings/theme`);

    if (!res.ok) {
      return getCachedUiTheme();
    }

    const data = await res.json();
    return applyUiTheme(data.theme);
  } catch {
    return getCachedUiTheme();
  }
};

/** Saves the system theme (admin only) and applies it on success. */
export const saveSystemUiTheme = async (theme, token) => {
  const res = await fetch(`${apiBase()}/api/settings/theme`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ theme: normalizeUiTheme(theme) })
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    throw new Error(data.message || data.error || "Failed to update theme.");
  }

  return applyUiTheme(data.theme);
};
