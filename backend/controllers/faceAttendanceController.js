import { Op } from "sequelize";
import AttendanceRecord from "../models/AttendanceRecord.js";
import FaceAttendanceAttempt from "../models/FaceAttendanceAttempt.js";
import User from "../models/User.js";
import { assignDailyTimeSlots } from "./attendanceController.js";
import {
  MAX_DAILY_PUNCHES,
  MAX_FAILED_ATTEMPTS,
  SLOT_LABELS,
  findDuplicateFace,
  getAttendanceClock,
  getRecordPunches,
  isDuplicatePunch,
  isFaceMatch,
  normalizeDescriptor,
  normalizeEnrollmentDescriptors,
  parseStoredDescriptors,
  resolvePunchSlot,
  summarizeAttempts
} from "../utils/faceRecognition.js";

const FACE_SOURCE_FILE = "face-recognition";
const USER_FACE_ATTRIBUTES = [
  "id", "CompleteName", "email", "role", "campus", "department", "employeeBiometricId",
  "isBanned", "faceDescriptors", "faceRegisteredAt"
];

// Serialize verification per user so parallel requests cannot slip past the
// 3-attempt limit.
const userLocks = new Map();
const withUserLock = async (userId, task) => {
  const previous = userLocks.get(userId) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  const chained = previous.then(() => current);
  userLocks.set(userId, chained);
  await previous;
  try {
    return await task();
  } finally {
    release();
    if (userLocks.get(userId) === chained) userLocks.delete(userId);
  }
};

const getClientIp = (req) => String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim().slice(0, 64) || null;

const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "Employee";

const loadAttemptState = async (userId, date) => {
  const attempts = await FaceAttendanceAttempt.findAll({
    where: { userId, attemptDate: date },
    attributes: ["id", "result", "createdAt"],
    order: [["createdAt", "ASC"], ["id", "ASC"]]
  });

  return summarizeAttempts(attempts.map((attempt) => attempt.get({ plain: true })));
};

const findTodayRecord = async (user, date) => {
  const or = [{ matchedUserId: user.id }];
  if (user.employeeBiometricId) or.unshift({ employeeBiometricId: user.employeeBiometricId });

  const records = await AttendanceRecord.findAll({
    where: { attendanceDate: date, [Op.or]: or },
    order: [["id", "ASC"]]
  });

  // Prefer the row keyed by biometric ID (the one file uploads merge into).
  return records.find((record) => record.employeeBiometricId === user.employeeBiometricId) || records[0] || null;
};

const describeSlots = (record) => ({
  amTimeIn: record?.amTimeIn || null,
  amTimeOut: record?.noonTimeOut || record?.amTimeOut || null,
  pmTimeIn: record?.noonTimeIn || record?.pmTimeIn || null,
  pmTimeOut: record?.pmTimeOut || null
});

const buildStatus = async (user) => {
  const clock = getAttendanceClock();
  const [state, record] = await Promise.all([
    loadAttemptState(user.id, clock.date),
    findTodayRecord(user, clock.date)
  ]);
  const punches = getRecordPunches(record);

  return {
    registered: parseStoredDescriptors(user.faceDescriptors).length > 0,
    registeredAt: user.faceRegisteredAt || null,
    hasBiometricId: Boolean(user.employeeBiometricId),
    date: clock.date,
    serverTime: clock.time,
    ...state,
    punches,
    slots: describeSlots(record),
    punchesRemaining: Math.max(0, MAX_DAILY_PUNCHES - punches.length)
  };
};

const recordAttempt = (user, clock, req, fields) => FaceAttendanceAttempt.create({
  userId: user.id,
  employeeBiometricId: user.employeeBiometricId || null,
  employeeName: user.CompleteName,
  attemptDate: clock.date,
  attemptTime: clock.time,
  ipAddress: getClientIp(req),
  ...fields
});

/**
 * Core face attendance flow shared by the logged-in page and the kiosk:
 * locked? → compare face → failed (counts toward 3) or success → punch.
 */
const verifyAndPunch = async ({ user, descriptor, source, req, res }) => withUserLock(user.id, async () => {
  if (user.isBanned) {
    return res.status(403).json({ matched: false, message: "This account is banned. Please contact the administrator." });
  }

  const stored = parseStoredDescriptors(user.faceDescriptors);
  if (stored.length === 0) {
    return res.status(409).json({ matched: false, notRegistered: true, message: "No face is registered for this account yet." });
  }

  if (!user.employeeBiometricId) {
    return res.status(409).json({ matched: false, message: "No employee/biometric ID is assigned to this account. Please contact HR." });
  }

  const clock = getAttendanceClock();
  const state = await loadAttemptState(user.id, clock.date);

  if (state.locked) {
    return res.status(423).json({
      matched: false,
      ...state,
      message: `Face attendance failed ${MAX_FAILED_ATTEMPTS} times and is locked for today. Please contact HR or the administrator.`
    });
  }

  const probe = normalizeDescriptor(descriptor);
  if (!probe) {
    // Bad capture: not counted as an attempt.
    return res.status(400).json({ matched: false, ...state, message: "No valid face data received. Please try again." });
  }

  const { match, distance } = isFaceMatch(stored, probe);
  const roundedDistance = Math.round(distance * 1000) / 1000;

  if (!match) {
    await recordAttempt(user, clock, req, { result: "failed", source, distance: roundedDistance, reason: "Face did not match" });
    const nextState = await loadAttemptState(user.id, clock.date);

    return res.status(200).json({
      matched: false,
      ...nextState,
      message: nextState.locked
        ? `Face not recognized. You have used all ${MAX_FAILED_ATTEMPTS} attempts — face attendance is locked for today. Please contact HR.`
        : `Face not recognized. ${nextState.attemptsRemaining} attempt${nextState.attemptsRemaining === 1 ? "" : "s"} remaining.`
    });
  }

  const record = await findTodayRecord(user, clock.date);
  const punches = getRecordPunches(record);

  if (punches.length >= MAX_DAILY_PUNCHES) {
    await recordAttempt(user, clock, req, { result: "success", source, distance: roundedDistance, reason: "All punches already recorded" });
    return res.status(409).json({
      matched: true,
      ...(await buildStatus(user)),
      message: "Face recognized, but all time entries for today are already recorded."
    });
  }

  if (isDuplicatePunch(punches, clock.time)) {
    await recordAttempt(user, clock, req, { result: "success", source, distance: roundedDistance, reason: "Duplicate punch ignored" });
    return res.status(409).json({
      matched: true,
      ...(await buildStatus(user)),
      message: "Face recognized. Your attendance was already recorded a moment ago."
    });
  }

  const slots = assignDailyTimeSlots([...punches, clock.time]);
  let saved;

  if (record) {
    saved = await record.update({
      ...slots,
      matchedUserId: user.id,
      employeeName: user.CompleteName,
      sourceFileName: record.sourceFileName || FACE_SOURCE_FILE
    });
  } else {
    saved = await AttendanceRecord.create({
      ...slots,
      employeeBiometricId: user.employeeBiometricId,
      employeeName: user.CompleteName,
      attendanceDate: clock.date,
      matchedUserId: user.id,
      uploadedBy: user.id,
      sourceFileName: FACE_SOURCE_FILE,
      remarks: null
    });
  }

  const slot = resolvePunchSlot(slots, clock.time);
  await recordAttempt(user, clock, req, {
    result: "success",
    source,
    distance: roundedDistance,
    punchSlot: slot,
    attendanceRecordId: saved.id
  });

  return res.json({
    matched: true,
    punch: { date: clock.date, time: clock.time, slot, label: SLOT_LABELS[slot] || "Time recorded" },
    employee: { name: user.CompleteName, firstName: firstName(user.CompleteName) },
    ...(await buildStatus(user)),
    message: `Attendance recorded: ${SLOT_LABELS[slot] || "time entry"} at ${clock.time}.`
  });
});

const ensureFaceIsUnique = async (descriptors, excludeUserId = null) => {
  const enrolledUsers = await User.findAll({
    where: { faceDescriptors: { [Op.ne]: null } },
    attributes: ["id", "faceDescriptors"]
  });

  return findDuplicateFace(enrolledUsers, descriptors, { excludeUserId });
};

/** Used by registration (authController) and self-enrollment. */
export const validateNewFaceEnrollment = async (rawDescriptors, excludeUserId = null) => {
  const { descriptors, error } = normalizeEnrollmentDescriptors(rawDescriptors);
  if (error) return { error, status: 400 };

  const duplicate = await ensureFaceIsUnique(descriptors, excludeUserId);
  if (duplicate) {
    return { error: "This face is already registered to another account.", status: 409 };
  }

  return { descriptors };
};

/* ---------------------------- Logged-in user ---------------------------- */

const loadSelf = (req) => User.findByPk(req.user.id, { attributes: USER_FACE_ATTRIBUTES });

export const getMyFaceStatus = async (req, res) => {
  try {
    const user = await loadSelf(req);
    if (!user) return res.status(404).json({ message: "User not found." });

    const status = await buildStatus(user);
    const history = await FaceAttendanceAttempt.findAll({
      where: { userId: user.id, attemptDate: status.date },
      attributes: ["id", "attemptTime", "result", "source", "punchSlot", "reason"],
      order: [["createdAt", "DESC"], ["id", "DESC"]],
      limit: 20
    });

    res.set("Cache-Control", "no-store");
    res.json({ ...status, history });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

export const enrollMyFace = async (req, res) => {
  try {
    const user = await loadSelf(req);
    if (!user) return res.status(404).json({ message: "User not found." });

    if (parseStoredDescriptors(user.faceDescriptors).length > 0) {
      return res.status(409).json({ message: "Your face is already registered. Ask HR or the administrator to reset it if you need to re-register." });
    }

    const { descriptors, error, status } = await validateNewFaceEnrollment(req.body?.descriptors, user.id);
    if (error) return res.status(status).json({ message: error });

    await user.update({ faceDescriptors: JSON.stringify(descriptors), faceRegisteredAt: new Date() });

    res.json({ message: "Face registered successfully.", ...(await buildStatus(user)) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

export const verifyMyFace = async (req, res) => {
  try {
    const user = await loadSelf(req);
    if (!user) return res.status(404).json({ message: "User not found." });

    return await verifyAndPunch({ user, descriptor: req.body?.descriptor, source: "self", req, res });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

/* -------------------------------- Kiosk -------------------------------- */

const findKioskUser = async (rawId) => {
  const employeeBiometricId = String(rawId || "").trim();
  if (!employeeBiometricId || employeeBiometricId.length > 64) return null;
  return User.findOne({ where: { employeeBiometricId }, attributes: USER_FACE_ATTRIBUTES });
};

export const kioskLookup = async (req, res) => {
  try {
    const user = await findKioskUser(req.body?.employeeBiometricId);
    if (!user || user.isBanned) {
      return res.status(404).json({ message: "Employee ID not found." });
    }

    const status = await buildStatus(user);
    res.json({
      employee: { firstName: firstName(user.CompleteName) },
      registered: status.registered,
      date: status.date,
      serverTime: status.serverTime,
      failedAttempts: status.failedAttempts,
      attemptsRemaining: status.attemptsRemaining,
      maxAttempts: status.maxAttempts,
      locked: status.locked,
      punchesRemaining: status.punchesRemaining
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

export const kioskVerify = async (req, res) => {
  try {
    const user = await findKioskUser(req.body?.employeeBiometricId);
    if (!user || user.isBanned) {
      return res.status(404).json({ message: "Employee ID not found." });
    }

    return await verifyAndPunch({ user, descriptor: req.body?.descriptor, source: "kiosk", req, res });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

/* ----------------------------- Admin / HR ------------------------------ */

const getRequester = (req) => User.findByPk(req.user.id, { attributes: ["id", "role", "campus"] });

const isInScope = (requester, user) => {
  if (String(requester.role).toLowerCase() !== "hr") return true;
  return String(user.campus || "").trim().toLowerCase() === String(requester.campus || "").trim().toLowerCase();
};

export const getFaceAttendanceOverview = async (req, res) => {
  try {
    const requester = await getRequester(req);
    if (!requester) return res.status(401).json({ message: "Unauthorized request." });

    const requestedDate = String(req.query.date || "").trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : getAttendanceClock().date;

    const where = { role: { [Op.ne]: "admin" } };
    if (String(requester.role).toLowerCase() === "hr") {
      where.campus = String(requester.campus || "").trim().toLowerCase();
    }

    const users = await User.findAll({
      where,
      attributes: ["id", "CompleteName", "email", "employeeBiometricId", "department", "campus", "faceRegisteredAt", "faceDescriptors"],
      order: [["CompleteName", "ASC"]]
    });
    const userIds = users.map((user) => user.id);

    const attempts = userIds.length === 0 ? [] : await FaceAttendanceAttempt.findAll({
      where: { attemptDate: date, userId: { [Op.in]: userIds } },
      order: [["createdAt", "ASC"], ["id", "ASC"]]
    });

    const attemptsByUser = new Map();
    attempts.forEach((attempt) => {
      const list = attemptsByUser.get(attempt.userId) || [];
      list.push(attempt.get({ plain: true }));
      attemptsByUser.set(attempt.userId, list);
    });

    const employees = users.map((user) => {
      const userAttempts = attemptsByUser.get(user.id) || [];
      const state = summarizeAttempts(userAttempts);
      const last = userAttempts[userAttempts.length - 1] || null;

      return {
        id: user.id,
        name: user.CompleteName,
        email: user.email,
        employeeBiometricId: user.employeeBiometricId,
        department: user.department || user.campus,
        registered: parseStoredDescriptors(user.faceDescriptors).length > 0,
        registeredAt: user.faceRegisteredAt,
        ...state,
        successCount: userAttempts.filter((attempt) => attempt.result === "success").length,
        failedCount: userAttempts.filter((attempt) => attempt.result === "failed").length,
        lastAttempt: last ? { result: last.result, time: last.attemptTime, source: last.source } : null
      };
    });

    const log = [...attempts].reverse().slice(0, 300).map((attempt) => ({
      id: attempt.id,
      userId: attempt.userId,
      employeeName: attempt.employeeName,
      employeeBiometricId: attempt.employeeBiometricId,
      time: attempt.attemptTime,
      result: attempt.result,
      source: attempt.source,
      distance: attempt.distance,
      punchSlot: attempt.punchSlot,
      reason: attempt.reason
    }));

    res.set("Cache-Control", "no-store");
    res.json({
      date,
      maxAttempts: MAX_FAILED_ATTEMPTS,
      totals: {
        employees: employees.length,
        registered: employees.filter((employee) => employee.registered).length,
        locked: employees.filter((employee) => employee.locked).length,
        successes: attempts.filter((attempt) => attempt.result === "success").length,
        failures: attempts.filter((attempt) => attempt.result === "failed").length
      },
      employees,
      log
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

const loadScopedTarget = async (req, res) => {
  const requester = await getRequester(req);
  if (!requester) {
    res.status(401).json({ message: "Unauthorized request." });
    return null;
  }

  const user = await User.findByPk(req.params.id, { attributes: USER_FACE_ATTRIBUTES });
  if (!user || !isInScope(requester, user)) {
    res.status(404).json({ message: "Employee not found." });
    return null;
  }

  return { requester, user };
};

export const unlockFaceAttempts = async (req, res) => {
  try {
    const target = await loadScopedTarget(req, res);
    if (!target) return undefined;

    const clock = getAttendanceClock();
    await recordAttempt(target.user, clock, req, {
      result: "reset",
      source: "admin",
      reason: "Attempts reset by HR/admin",
      performedBy: target.requester.id
    });

    res.json({ message: `${target.user.CompleteName} can try face attendance again (${MAX_FAILED_ATTEMPTS} new attempts).` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

export const resetFaceEnrollment = async (req, res) => {
  try {
    const target = await loadScopedTarget(req, res);
    if (!target) return undefined;

    await target.user.update({ faceDescriptors: null, faceRegisteredAt: null });

    res.json({ message: `Face registration cleared for ${target.user.CompleteName}. They will be asked to register their face on next sign in.` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};
