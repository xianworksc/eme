import express from "express";
import auth from "../middleware/authMiddleware.js";
import adminOnly from "../middleware/adminOnly.js";
import adminOrHrOnly from "../middleware/adminOrHrOnly.js";
import {
  getMyOfficialTime,
  getOfficialTimeSettings,
  updateDefaultOfficialTime,
  updateOfficeOfficialTime
} from "../controllers/officialTimeController.js";

const router = express.Router();

const payrollRolesOnly = (req, res, next) => {
  if (!req.user || !["admin", "hr", "accounting"].includes(req.user.role)) {
    return res.status(403).json({ message: "Admin, HR or accounting access required." });
  }
  next();
};

router.use(auth);

router.get("/me", getMyOfficialTime);
router.get("/", payrollRolesOnly, getOfficialTimeSettings);
router.put("/default", adminOnly, updateDefaultOfficialTime);
router.put("/offices/:office", adminOrHrOnly, updateOfficeOfficialTime);

export default router;
