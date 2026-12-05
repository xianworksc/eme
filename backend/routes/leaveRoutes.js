import express from "express";
import auth from "../middleware/authMiddleware.js";
import adminOrHrOnly from "../middleware/adminOrHrOnly.js";
import {
  listLeaveRecords,
  createLeaveRecord,
  updateLeaveRecord,
  deleteLeaveRecord,
  getMyLeaves,
  applyMyWellnessLeave,
  cancelMyLeave,
  getWellnessBalance,
  checkLeaveServiceCredits
} from "../controllers/leaveController.js";

const router = express.Router();
// Every signed-in employee can see their own leave, apply for wellness
// leave (pending until HR approves) and withdraw a pending application.
router.get("/me", auth, getMyLeaves);
router.post("/me/wellness", auth, applyMyWellnessLeave);
router.delete("/me/:id", auth, cancelMyLeave);
router.use(auth, adminOrHrOnly);
router.get("/wellness", getWellnessBalance);
router.post("/credit-check", checkLeaveServiceCredits);
router.get("/", listLeaveRecords);
router.post("/", createLeaveRecord);
router.put("/:id", updateLeaveRecord);
router.delete("/:id", deleteLeaveRecord);

export default router;
