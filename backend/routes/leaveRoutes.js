import express from "express";
import auth from "../middleware/authMiddleware.js";
import adminOrHrOnly from "../middleware/adminOrHrOnly.js";
import {
  listLeaveRecords,
  createLeaveRecord,
  updateLeaveRecord,
  deleteLeaveRecord
} from "../controllers/leaveController.js";

const router = express.Router();
router.use(auth, adminOrHrOnly);
router.get("/", listLeaveRecords);
router.post("/", createLeaveRecord);
router.put("/:id", updateLeaveRecord);
router.delete("/:id", deleteLeaveRecord);

export default router;
