import AppSetting from "../models/AppSetting.js";
import {
  DEFAULT_OFFICIAL_TIME,
  parseStoredOfficialTime,
  resolveOfficialTime
} from "./officialTime.js";

export const OFFICIAL_TIME_SETTING_KEY = "officialTime";

const normalizeOffice = (value) => {
  const normalized = String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
  return normalized === "mayors office" ? "mayor's office" : normalized;
};

/**
 * { default: schedule, offices: { [office]: schedule }, updatedAt }
 * stored as JSON in AppSettings.
 */
export const getOfficialTimeConfig = async () => {
  const setting = await AppSetting.findOne({ where: { key: OFFICIAL_TIME_SETTING_KEY } });
  let raw = {};
  try {
    raw = setting?.value ? JSON.parse(setting.value) : {};
  } catch {
    raw = {};
  }

  const offices = {};
  Object.entries(raw.offices || {}).forEach(([office, schedule]) => {
    const parsed = parseStoredOfficialTime(schedule);
    if (parsed) offices[normalizeOffice(office)] = parsed;
  });

  return {
    default: parseStoredOfficialTime(raw.default) || { ...DEFAULT_OFFICIAL_TIME },
    offices,
    updatedAt: setting?.updatedAt || null
  };
};

const saveConfig = async (config, userId) => {
  const value = JSON.stringify({ default: config.default, offices: config.offices });
  const [setting, created] = await AppSetting.findOrCreate({
    where: { key: OFFICIAL_TIME_SETTING_KEY },
    defaults: { value, updatedBy: userId || null }
  });
  if (!created) {
    setting.value = value;
    setting.updatedBy = userId || null;
    await setting.save();
  }
  return { ...config, updatedAt: setting.updatedAt || null };
};

export const saveDefaultOfficialTime = async (schedule, userId) => {
  const config = await getOfficialTimeConfig();
  return saveConfig({ ...config, default: schedule }, userId);
};

/** Pass `null` to make the office follow the system default again. */
export const saveOfficeOfficialTime = async (office, schedule, userId) => {
  const config = await getOfficialTimeConfig();
  const offices = { ...config.offices };
  const key = normalizeOffice(office);
  if (schedule) offices[key] = schedule;
  else delete offices[key];
  return saveConfig({ ...config, offices }, userId);
};

/** Effective schedule for a user row (needs `officialTime` and `campus`). */
export const resolveUserOfficialTime = (user, config) =>
  resolveOfficialTime({
    employeeOverride: user?.officialTime,
    officeSchedule: config?.offices?.[normalizeOffice(user?.campus)],
    systemDefault: config?.default
  });

export { normalizeOffice };
