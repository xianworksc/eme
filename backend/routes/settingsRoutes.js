import express from "express";
import auth from "../middleware/authMiddleware.js";
import adminOnly from "../middleware/adminOnly.js";
import { getUiTheme, updateUiTheme } from "../controllers/settingsController.js";

const router = express.Router();

router.get("/theme", getUiTheme);
router.put("/theme", auth, adminOnly, updateUiTheme);

export default router;
