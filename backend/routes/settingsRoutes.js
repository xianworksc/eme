import express from "express";
import auth from "../middleware/authMiddleware.js";
import adminOnly from "../middleware/adminOnly.js";
import adminOrHrOnly from "../middleware/adminOrHrOnly.js";
import { uploadBrandingImage } from "../middleware/upload.js";
import {
  getOrganization,
  getPayslipSettingsHandler,
  getServiceCreditSettingsHandler,
  updateServiceCreditSettingsHandler,
  getUiTheme,
  updateOrganization,
  updatePayslipSettingsHandler,
  updateUiTheme,
  uploadBrandingImageHandler
} from "../controllers/settingsController.js";

const router = express.Router();

router.get("/theme", getUiTheme);
router.put("/theme", auth, adminOnly, updateUiTheme);

// Organization name, contact details and logos (public for the login page).
router.get("/organization", getOrganization);
router.put("/organization", auth, adminOnly, updateOrganization);

// Payslip certifying officer and PERA.
router.get("/payslip", auth, getPayslipSettingsHandler);
router.put("/payslip", auth, adminOnly, updatePayslipSettingsHandler);

// Logo / second logo / signature images.
// How service credits are entered (date range or overtime hours).
router.get("/service-credits", auth, getServiceCreditSettingsHandler);
router.put("/service-credits", auth, adminOrHrOnly, updateServiceCreditSettingsHandler);

router.post("/images/:slot", auth, adminOnly, uploadBrandingImage.single("image"), uploadBrandingImageHandler);

export default router;
