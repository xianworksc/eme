import fs from "fs";
import path from "path";
import AppSetting from "../models/AppSetting.js";
import { brandingDir } from "../middleware/upload.js";
import { validateOrganization, validatePayslipSettings } from "../utils/organizationSettings.js";
import {
  getOrganizationSettings,
  getPayslipSettings,
  saveOrganizationSettings,
  savePayslipSettings,
  getServiceCreditSettings,
  saveServiceCreditSettings
} from "../utils/organizationSettingsService.js";
import { SERVICE_CREDIT_ENTRY_METHODS } from "../utils/serviceCredits.js";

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

// ---------------------------------------------------------------------------
// Organization branding and payslip settings
// ---------------------------------------------------------------------------

const ORGANIZATION_FIELDS = ["name", "systemName", "address", "email", "website", "phone", "emailDomain", "logoUrl", "secondaryLogoUrl"];
const PAYSLIP_FIELDS = ["title", "certifiedByName", "certifiedByPosition", "certifiedByLabel", "signatureUrl", "pera", "deductionTypes", "minimumNetPay"];
const IMAGE_SLOTS = { logo: ["organization", "logoUrl"], secondaryLogo: ["organization", "secondaryLogoUrl"], signature: ["payslip", "signatureUrl"] };

const pick = (body, fields) => fields.reduce((result, field) => {
  if (body?.[field] !== undefined) result[field] = body[field];
  return result;
}, {});

// Deletes a previously uploaded branding image that is no longer used.
const removeBrandingFile = (url) => {
  const name = path.basename(String(url || ""));
  if (!name || !String(url).startsWith("/uploads/branding/")) return;
  fs.promises.unlink(path.join(brandingDir, name)).catch(() => {});
};

/** GET /api/settings/organization (public: the login page shows it). */
export const getOrganization = async (req, res) => {
  try {
    return res.json(await getOrganizationSettings());
  } catch (err) {
    return res.status(500).json({ message: "Failed to load organization settings.", error: err.message });
  }
};

/** PUT /api/settings/organization (admin) */
export const updateOrganization = async (req, res) => {
  try {
    const changes = pick(req.body, ORGANIZATION_FIELDS);
    const errors = validateOrganization(changes);
    if (errors.length) return res.status(400).json({ message: errors.join(" "), errors });
    const before = (await getOrganizationSettings()).organization;
    const saved = await saveOrganizationSettings(changes, req.user?.id);
    for (const key of ["logoUrl", "secondaryLogoUrl"]) {
      if (before[key] && before[key] !== saved.organization[key]) removeBrandingFile(before[key]);
    }
    return res.json({ message: "Organization settings saved.", ...saved });
  } catch (err) {
    return res.status(500).json({ message: "Failed to save organization settings.", error: err.message });
  }
};

/** GET /api/settings/payslip (any signed-in user: payslips show it). */
export const getPayslipSettingsHandler = async (req, res) => {
  try {
    return res.json(await getPayslipSettings());
  } catch (err) {
    return res.status(500).json({ message: "Failed to load payslip settings.", error: err.message });
  }
};

/** PUT /api/settings/payslip (admin) */
export const updatePayslipSettingsHandler = async (req, res) => {
  try {
    const changes = pick(req.body, PAYSLIP_FIELDS);
    const errors = validatePayslipSettings(changes);
    if (errors.length) return res.status(400).json({ message: errors.join(" "), errors });
    const before = (await getPayslipSettings()).payslip;
    const saved = await savePayslipSettings(changes, req.user?.id);
    if (before.signatureUrl && before.signatureUrl !== saved.payslip.signatureUrl) removeBrandingFile(before.signatureUrl);
    return res.json({ message: "Payslip settings saved.", ...saved });
  } catch (err) {
    return res.status(500).json({ message: "Failed to save payslip settings.", error: err.message });
  }
};

/**
 * POST /api/settings/images/:slot (admin, multipart "image")
 * slot: logo | secondaryLogo | signature. Saves the image and points the
 * matching setting at it.
 */
export const uploadBrandingImageHandler = async (req, res) => {
  const target = IMAGE_SLOTS[req.params.slot];
  if (!target) {
    if (req.file) removeBrandingFile(`/uploads/branding/${req.file.filename}`);
    return res.status(400).json({ message: "Unknown image slot." });
  }
  if (!req.file) return res.status(400).json({ message: "Choose an image to upload." });
  const url = `/uploads/branding/${req.file.filename}`;
  try {
    const [group, field] = target;
    if (group === "organization") {
      const before = (await getOrganizationSettings()).organization[field];
      const saved = await saveOrganizationSettings({ [field]: url }, req.user?.id);
      if (before && before !== url) removeBrandingFile(before);
      return res.json({ message: "Image uploaded.", url, ...saved });
    }
    const before = (await getPayslipSettings()).payslip[field];
    const saved = await savePayslipSettings({ [field]: url }, req.user?.id);
    if (before && before !== url) removeBrandingFile(before);
    return res.json({ message: "Image uploaded.", url, ...saved });
  } catch (err) {
    removeBrandingFile(url);
    return res.status(500).json({ message: "Failed to save the image.", error: err.message });
  }
};

/** GET /api/settings/service-credits (any signed-in user). */
export const getServiceCreditSettingsHandler = async (req, res) => {
  try {
    return res.json({ ...(await getServiceCreditSettings()), entryMethods: SERVICE_CREDIT_ENTRY_METHODS });
  } catch (err) {
    return res.status(500).json({ message: "Failed to load service credit settings.", error: err.message });
  }
};

/** PUT /api/settings/service-credits { entryMethod } (admin or HR). */
export const updateServiceCreditSettingsHandler = async (req, res) => {
  try {
    const entryMethod = String(req.body?.entryMethod || "");
    if (!Object.hasOwn(SERVICE_CREDIT_ENTRY_METHODS, entryMethod)) {
      return res.status(400).json({ message: "Choose how service credits are entered: date range or overtime hours." });
    }
    const saved = await saveServiceCreditSettings({ entryMethod }, req.user?.id);
    return res.json({ message: "Service credit settings saved.", ...saved, entryMethods: SERVICE_CREDIT_ENTRY_METHODS });
  } catch (err) {
    return res.status(500).json({ message: "Failed to save service credit settings.", error: err.message });
  }
};
