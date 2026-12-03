import express from "express";
import auth from "../middleware/authMiddleware.js";
import adminOrHrOnly from "../middleware/adminOrHrOnly.js";
import { getDeductionSettingsHandler, updateDeductionSettingsHandler } from "../controllers/deductionSettingsController.js";

const router = express.Router();

const payrollRolesOnly = (req, res, next) => {
  if (!req.user || !["admin", "hr", "accounting"].includes(req.user.role)) {
    return res.status(403).json({ message: "Admin, HR or accounting access required." });
  }
  next();
};

router.use(auth);
router.get("/", payrollRolesOnly, getDeductionSettingsHandler);
router.put("/", adminOrHrOnly, updateDeductionSettingsHandler);

export default router;
