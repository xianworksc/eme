import AppSetting from "../models/AppSetting.js";
import User from "../models/User.js";
import { DEFAULT_DEDUCTION_SETTINGS, normalizeDeductionSettings } from "./governmentDeductions.js";

export const DEDUCTION_SETTINGS_KEY = "governmentDeductions";

const parse = (value) => {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

/** The configured government deduction rates (defaults when never saved). */
export const getDeductionSettings = async () => {
  const row = await AppSetting.findOne({ where: { key: DEDUCTION_SETTINGS_KEY } });
  const stored = row?.value ? parse(row.value) : null;
  return {
    settings: normalizeDeductionSettings(stored),
    customized: Boolean(stored),
    updatedAt: row?.updatedAt || null,
    updatedBy: row?.updatedBy || null
  };
};

export const describeDeductionSettings = async () => {
  const current = await getDeductionSettings();
  let updatedByName = null;
  if (current.updatedBy) {
    const user = await User.findByPk(current.updatedBy, { attributes: ["id", "CompleteName", "role"] });
    updatedByName = user ? `${user.CompleteName}${user.role ? ` (${user.role})` : ""}` : null;
  }
  return { ...current, updatedByName, defaults: DEFAULT_DEDUCTION_SETTINGS };
};

export const saveDeductionSettings = async (settings, userId) => {
  const value = settings ? JSON.stringify(settings) : null;
  const [row, created] = await AppSetting.findOrCreate({
    where: { key: DEDUCTION_SETTINGS_KEY },
    defaults: { value, updatedBy: userId || null }
  });
  if (!created) {
    row.value = value;
    row.updatedBy = userId || null;
    await row.save();
  }
  return describeDeductionSettings();
};
