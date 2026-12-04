import express from "express";
import auth from "../middleware/authMiddleware.js";
import adminOrHrOnly from "../middleware/adminOrHrOnly.js";
import rateLimit from "../middleware/rateLimit.js";
import {
  enrollMyFace,
  getFaceAttendanceOverview,
  getMyFaceStatus,
  kioskLookup,
  kioskVerify,
  resetFaceEnrollment,
  unlockFaceAttempts,
  verifyMyFace
} from "../controllers/faceAttendanceController.js";

const router = express.Router();

// Public attendance kiosk: employee ID + face.
const kioskLimiter = rateLimit({ windowMs: 60_000, max: 40 });
router.post("/kiosk/lookup", kioskLimiter, kioskLookup);
router.post("/kiosk/verify", kioskLimiter, kioskVerify);

// Logged-in employee.
router.get("/me", auth, getMyFaceStatus);
router.post("/me/enroll", auth, enrollMyFace);
router.post("/me/verify", auth, verifyMyFace);

// HR / admin monitoring.
router.get("/admin/overview", auth, adminOrHrOnly, getFaceAttendanceOverview);
router.post("/admin/users/:id/unlock", auth, adminOrHrOnly, unlockFaceAttempts);
router.delete("/admin/users/:id/face", auth, adminOrHrOnly, resetFaceEnrollment);

export default router;
