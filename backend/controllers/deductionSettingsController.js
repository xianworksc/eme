import { validateDeductionSettings } from "../utils/governmentDeductions.js";
import { describeDeductionSettings, saveDeductionSettings } from "../utils/deductionSettingsService.js";

const canEdit = (role) => ["admin", "hr"].includes(role);

/** GET /api/deduction-settings — admin, HR and accounting can read. */
export const getDeductionSettingsHandler = async (req, res) => {
  try {
    const data = await describeDeductionSettings();
    res.json({ ...data, canEdit: canEdit(req.user?.role) });
  } catch (err) {
    res.status(500).json({ message: "Failed to load government deduction settings.", error: err.message });
  }
};

/**
 * PUT /api/deduction-settings — admin or HR.
 * Body: the settings object, or { reset: true } to go back to the 2026 defaults.
 */
export const updateDeductionSettingsHandler = async (req, res) => {
  try {
    if (req.body?.reset) {
      const data = await saveDeductionSettings(null, req.user.id);
      return res.json({ ...data, canEdit: true, message: "Government deductions reset to the 2026 statutory rates." });
    }

    const { value, error } = validateDeductionSettings(req.body?.settings ?? req.body);
    if (error) return res.status(400).json({ message: error });

    const data = await saveDeductionSettings(value, req.user.id);
    return res.json({ ...data, canEdit: true, message: "Government deduction settings saved. New payroll computations use these rates." });
  } catch (err) {
    return res.status(500).json({ message: "Failed to save government deduction settings.", error: err.message });
  }
};
