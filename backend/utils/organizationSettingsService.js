import AppSetting from "../models/AppSetting.js";
import {
  ORGANIZATION_KEY,
  PAYSLIP_SETTINGS_KEY,
  normalizeOrganization,
  normalizePayslipSettings
} from "./organizationSettings.js";
import { SERVICE_CREDIT_SETTINGS_KEY, normalizeServiceCreditSettings } from "./serviceCredits.js";

const parse = (value) => {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const readSetting = async (key) => {
  const row = await AppSetting.findOne({ where: { key } });
  return { stored: row?.value ? parse(row.value) : null, row };
};

const writeSetting = async (key, value, userId) => {
  const serialized = JSON.stringify(value);
  const [row, created] = await AppSetting.findOrCreate({
    where: { key },
    defaults: { value: serialized, updatedBy: userId || null }
  });
  if (!created) {
    row.value = serialized;
    row.updatedBy = userId || null;
    await row.save();
  }
  return row;
};

/** Organization branding (defaults when never saved). */
export const getOrganizationSettings = async () => {
  const { stored, row } = await readSetting(ORGANIZATION_KEY);
  return { organization: normalizeOrganization(stored), customized: Boolean(stored), updatedAt: row?.updatedAt || null };
};

/** Merges `changes` into the saved organization settings. */
export const saveOrganizationSettings = async (changes, userId) => {
  const { organization } = await getOrganizationSettings();
  const next = normalizeOrganization({ ...organization, ...changes });
  await writeSetting(ORGANIZATION_KEY, next, userId);
  return getOrganizationSettings();
};

/** Payslip settings: certifying officer and PERA (defaults when never saved). */
export const getPayslipSettings = async () => {
  const { stored, row } = await readSetting(PAYSLIP_SETTINGS_KEY);
  return { payslip: normalizePayslipSettings(stored), customized: Boolean(stored), updatedAt: row?.updatedAt || null };
};

export const savePayslipSettings = async (changes, userId) => {
  const { payslip } = await getPayslipSettings();
  const next = normalizePayslipSettings({
    ...payslip,
    ...changes,
    pera: changes?.pera !== undefined ? { ...payslip.pera, ...changes.pera } : payslip.pera
  });
  await writeSetting(PAYSLIP_SETTINGS_KEY, next, userId);
  return getPayslipSettings();
};

/** Service credit settings: how admin/HR enter service credits. */
export const getServiceCreditSettings = async () => {
  const { stored, row } = await readSetting(SERVICE_CREDIT_SETTINGS_KEY);
  return { serviceCredits: normalizeServiceCreditSettings(stored), customized: Boolean(stored), updatedAt: row?.updatedAt || null };
};

export const saveServiceCreditSettings = async (changes, userId) => {
  const { serviceCredits } = await getServiceCreditSettings();
  await writeSetting(SERVICE_CREDIT_SETTINGS_KEY, normalizeServiceCreditSettings({ ...serviceCredits, ...changes }), userId);
  return getServiceCreditSettings();
};
