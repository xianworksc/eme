import {
  LGU_RATE_PRESETS,
  SALARY_TRANCHES,
  buildScheduleTable,
  getTranche,
  normalizeScheduleSettings,
  resolveTranche
} from "../utils/salarySchedule.js";
import { getSalaryScheduleSettings, saveSalaryScheduleSettings } from "../utils/salaryGradeService.js";

const trancheSummaries = () =>
  SALARY_TRANCHES.map(({ tranche, label, effectiveDate, legalBasis }) => ({ tranche, label, effectiveDate, legalBasis }));

/**
 * GET /api/salary-grades/schedule?tranche=1-4&date=YYYY-MM-DD
 * The salary schedule (SG 1–33 × Steps 1–8) with the configured adoption rate.
 */
export const getSalarySchedule = async (req, res) => {
  try {
    const settings = await getSalaryScheduleSettings();
    const requestedTranche = req.query?.tranche ? Number(req.query.tranche) : null;

    if (requestedTranche && !getTranche(requestedTranche)) {
      return res.status(400).json({ message: "Tranche must be 1, 2, 3 or 4." });
    }

    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query?.date || "")) ? req.query.date : undefined;
    const activeTranche = resolveTranche(settings, date);
    const schedule = buildScheduleTable({ settings, date, tranche: requestedTranche || activeTranche.tranche });

    return res.json({
      settings,
      activeTranche: activeTranche.tranche,
      tranches: trancheSummaries(),
      lguRatePresets: LGU_RATE_PRESETS,
      schedule
    });
  } catch (err) {
    return res.status(500).json({ message: "Failed to load the salary schedule.", error: err.message });
  }
};

/**
 * PUT /api/salary-grades/settings (admin only)
 * Body: { tranche: "auto" | 1-4, adoptionRate: 1-100 }
 */
export const updateSalaryScheduleSettings = async (req, res) => {
  try {
    const rawTranche = String(req.body?.tranche ?? "auto").trim().toLowerCase();
    if (rawTranche !== "auto" && !getTranche(rawTranche)) {
      return res.status(400).json({ message: "Tranche must be \"auto\" or 1–4." });
    }

    const rate = Number(req.body?.adoptionRate);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100) {
      return res.status(400).json({ message: "Adoption rate must be a percentage between 1 and 100." });
    }

    const settings = await saveSalaryScheduleSettings(
      normalizeScheduleSettings({ tranche: rawTranche, adoptionRate: rate }),
      req.user?.id
    );

    return res.json({
      message: "Salary schedule settings updated.",
      settings,
      activeTranche: resolveTranche(settings).tranche
    });
  } catch (err) {
    return res.status(500).json({ message: "Failed to update salary schedule settings.", error: err.message });
  }
};
