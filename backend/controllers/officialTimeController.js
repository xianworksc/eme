import { fn, col, where } from "sequelize";
import User from "../models/User.js";
import {
  OFFICIAL_TIME_PRESETS,
  officialTimePayload,
  validateOfficialTime
} from "../utils/officialTime.js";
import {
  getOfficialTimeConfig,
  normalizeOffice,
  resolveUserOfficialTime,
  saveDefaultOfficialTime,
  saveOfficeOfficialTime
} from "../utils/officialTimeService.js";

const roleOf = (user) => String(user?.role || "").trim().toLowerCase();

const describeConfig = (config) => ({
  default: officialTimePayload({ schedule: config.default, source: "default" }),
  offices: Object.fromEntries(
    Object.entries(config.offices).map(([office, schedule]) => [
      office,
      officialTimePayload({ schedule, source: "office" })
    ])
  ),
  presets: OFFICIAL_TIME_PRESETS,
  updatedAt: config.updatedAt
});

/** GET /api/official-time — system default, office schedules and presets. */
export const getOfficialTimeSettings = async (req, res) => {
  try {
    const config = await getOfficialTimeConfig();
    const payload = describeConfig(config);

    // Offices that currently have employees, with how many follow each rule.
    const users = await User.findAll({
      attributes: ["id", "campus", "role", "officialTime"],
      where: roleOf(req.user) === "hr"
        ? where(fn("LOWER", col("campus")), normalizeOffice(req.user?.campus) || "__invalid__")
        : undefined
    });

    const officeStats = {};
    users.forEach((user) => {
      if (roleOf(user) === "admin") return;
      const office = normalizeOffice(user.campus) || "unassigned";
      const stats = officeStats[office] || { office, employees: 0, personalOverrides: 0 };
      stats.employees += 1;
      if (resolveUserOfficialTime(user, config).source === "employee") stats.personalOverrides += 1;
      officeStats[office] = stats;
    });

    if (roleOf(req.user) === "hr") {
      const ownOffice = normalizeOffice(req.user?.campus);
      payload.offices = ownOffice && payload.offices[ownOffice] ? { [ownOffice]: payload.offices[ownOffice] } : {};
    }

    return res.json({
      ...payload,
      officeStats: Object.values(officeStats).sort((a, b) => a.office.localeCompare(b.office)),
      canEditDefault: roleOf(req.user) === "admin"
    });
  } catch (err) {
    return res.status(500).json({ message: "Failed to load official time settings.", error: err.message });
  }
};

/** GET /api/official-time/me — the signed-in employee's effective schedule. */
export const getMyOfficialTime = async (req, res) => {
  try {
    const [user, config] = await Promise.all([
      User.findByPk(req.user?.id, { attributes: ["id", "campus", "officialTime"] }),
      getOfficialTimeConfig()
    ]);
    if (!user) return res.status(404).json({ message: "User not found." });
    return res.json({ officialTime: officialTimePayload(resolveUserOfficialTime(user, config)) });
  } catch (err) {
    return res.status(500).json({ message: "Failed to load official time.", error: err.message });
  }
};

/** PUT /api/official-time/default — admin only. */
export const updateDefaultOfficialTime = async (req, res) => {
  const { value, error } = validateOfficialTime(req.body);
  if (error) return res.status(400).json({ message: error });

  try {
    const config = await saveDefaultOfficialTime(value, req.user?.id);
    return res.json({ message: "Default official time saved.", ...describeConfig(config) });
  } catch (err) {
    return res.status(500).json({ message: "Failed to save official time.", error: err.message });
  }
};

/**
 * PUT /api/official-time/offices/:office — admin, or HR for their own office.
 * Body: a schedule, or { reset: true } to follow the system default.
 */
export const updateOfficeOfficialTime = async (req, res) => {
  const office = normalizeOffice(decodeURIComponent(req.params.office || ""));
  if (!office) return res.status(400).json({ message: "Office is required." });

  if (roleOf(req.user) === "hr" && normalizeOffice(req.user?.campus) !== office) {
    return res.status(403).json({ message: "You can only set official time for your own office." });
  }

  let schedule = null;
  if (!req.body?.reset) {
    const { value, error } = validateOfficialTime(req.body);
    if (error) return res.status(400).json({ message: error });
    schedule = value;
  }

  try {
    const config = await saveOfficeOfficialTime(office, schedule, req.user?.id);
    return res.json({
      message: schedule ? "Office official time saved." : "Office now follows the default official time.",
      ...describeConfig(config)
    });
  } catch (err) {
    return res.status(500).json({ message: "Failed to save official time.", error: err.message });
  }
};

/**
 * PUT /api/admin/users/:id/official-time — admin, or HR within their office.
 * Body: { officialTime: schedule } or { officialTime: null } to follow the office.
 */
export const updateUserOfficialTime = async (req, res) => {
  try {
    const user = await User.findByPk(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found." });

    const requesterRole = roleOf(req.user);
    const allowed = requesterRole === "admin"
      || (requesterRole === "hr"
        && normalizeOffice(req.user?.campus)
        && normalizeOffice(req.user?.campus) === normalizeOffice(user.campus)
        && roleOf(user) !== "admin");
    if (!allowed) {
      return res.status(403).json({ message: "You can only manage employees within your campus." });
    }

    const raw = req.body?.officialTime;
    let stored = null;
    if (raw) {
      const { value, error } = validateOfficialTime(raw);
      if (error) return res.status(400).json({ message: error });
      stored = JSON.stringify(value);
    }

    user.officialTime = stored;
    await user.save();

    const config = await getOfficialTimeConfig();
    const officialTime = officialTimePayload(resolveUserOfficialTime(user, config));

    return res.json({
      message: stored
        ? `Official time for ${user.CompleteName}: ${officialTime.label}.`
        : `${user.CompleteName} now follows the ${officialTime.source === "office" ? "office" : "default"} official time.`,
      user: {
        id: user.id,
        officialTime
      }
    });
  } catch (err) {
    return res.status(500).json({ message: "Failed to update official time.", error: err.message });
  }
};
