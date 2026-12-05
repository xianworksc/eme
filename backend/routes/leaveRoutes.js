import express from "express";
import auth from "../middleware/authMiddleware.js";
import adminOrHrOnly from "../middleware/adminOrHrOnly.js";
import {
  listLeaveRecords,
  createLeaveRecord,
  updateLeaveRecord,
  deleteLeaveRecord,
  getMyLeaves,
  getWellnessBalance,
  checkLeaveServiceCredits
} from "../controllers/leaveController.js";

const router = express.Router();
// Every signed-in employee can see their own leave and wellness leave.
router.get("/me", auth, getMyLeaves);
router.use(auth, adminOrHrOnly);
router.get("/wellness", getWellnessBalance);
router.post("/credit-check", checkLeaveServiceCredits);
router.get("/", listLeaveRecords);
router.post("/", createLeaveRecord);
router.put("/:id", updateLeaveRecord);
router.delete("/:id", deleteLeaveRecord);

export default router;
