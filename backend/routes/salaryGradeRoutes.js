import express from "express";
import auth from "../middleware/authMiddleware.js";
import adminOnly from "../middleware/adminOnly.js";
import { getSalarySchedule, updateSalaryScheduleSettings } from "../controllers/salaryGradeController.js";

const router = express.Router();

const payrollRolesOnly = (req, res, next) => {
  if (!req.user || !["admin", "hr", "accounting"].includes(req.user.role)) {
    return res.status(403).json({ message: "Admin, HR or accounting access required." });
  }
  next();
};

router.use(auth);

router.get("/schedule", payrollRolesOnly, getSalarySchedule);
router.put("/settings", adminOnly, updateSalaryScheduleSettings);

export default router;
