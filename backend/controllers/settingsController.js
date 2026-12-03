import AppSetting from "../models/AppSetting.js";

export const UI_THEME_KEY = "uiTheme";
export const UI_THEMES = ["default", "adminlte"];
export const DEFAULT_UI_THEME = "default";

const normalizeTheme = (value) => {
  const theme = String(value || "").trim().toLowerCase();
  return UI_THEMES.includes(theme) ? theme : DEFAULT_UI_THEME;
};

/**
 * GET /api/settings/theme
 * Public so the login/sign-up pages can render with the system theme too.
 */
export const getUiTheme = async (req, res) => {
  try {
    const setting = await AppSetting.findOne({ where: { key: UI_THEME_KEY } });

    return res.json({
      theme: normalizeTheme(setting?.value),
      availableThemes: UI_THEMES,
      updatedAt: setting?.updatedAt || null
    });
  } catch (err) {
    return res.status(500).json({ message: "Failed to load theme setting.", error: err.message });
  }
};

/**
 * PUT /api/settings/theme  (admin only)
 * Body: { theme: "default" | "adminlte" }
 */
export const updateUiTheme = async (req, res) => {
  try {
    const requestedTheme = String(req.body?.theme || "").trim().toLowerCase();

    if (!UI_THEMES.includes(requestedTheme)) {
      return res.status(400).json({
        message: `Invalid theme. Allowed values: ${UI_THEMES.join(", ")}.`
      });
    }

    const [setting, created] = await AppSetting.findOrCreate({
      where: { key: UI_THEME_KEY },
      defaults: { value: requestedTheme, updatedBy: req.user?.id || null }
    });

    if (!created) {
      setting.value = requestedTheme;
      setting.updatedBy = req.user?.id || null;
      await setting.save();
    }

    return res.json({
      message: "Theme updated successfully.",
      theme: requestedTheme,
      availableThemes: UI_THEMES,
      updatedAt: setting.updatedAt
    });
  } catch (err) {
    return res.status(500).json({ message: "Failed to update theme setting.", error: err.message });
  }
};
