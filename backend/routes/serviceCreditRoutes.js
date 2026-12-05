import express from "express";
import auth from "../middleware/authMiddleware.js";
import adminOrHrOnly from "../middleware/adminOrHrOnly.js";
import {
  createServiceCredit,
  deleteServiceCredit,
  getMyServiceCredits,
  getServiceCredits,
  listServiceCreditEmployees,
  suggestServiceCredits,
  updateServiceCredit
} from "../controllers/serviceCreditController.js";

// Service credits: Compensatory Overtime Credits (COC) and their use as
// Compensatory Time-Off (CTO). HR and admin keep the ledger; every employee
// can see their own balance.
const router = express.Router();
router.get("/me", auth, getMyServiceCredits);
router.get("/employees", auth, adminOrHrOnly, listServiceCreditEmployees);
router.get("/suggestions", auth, adminOrHrOnly, suggestServiceCredits);
router.get("/", auth, adminOrHrOnly, getServiceCredits);
router.post("/", auth, adminOrHrOnly, createServiceCredit);
router.put("/:id", auth, adminOrHrOnly, updateServiceCredit);
router.delete("/:id", auth, adminOrHrOnly, deleteServiceCredit);

export default router;
