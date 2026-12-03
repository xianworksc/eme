import express from "express";
import auth from "../middleware/authMiddleware.js";
import adminOrHrOnly from "../middleware/adminOrHrOnly.js";
import { getDashboardAnalytics } from "../controllers/analyticsController.js";

const router = express.Router();

router.get("/dashboard", auth, adminOrHrOnly, getDashboardAnalytics);

export default router;
