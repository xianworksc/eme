import express from "express";
import auth from "../middleware/authMiddleware.js";
import adminOnly from "../middleware/adminOnly.js";
import adminOrHrOnly from "../middleware/adminOrHrOnly.js";
import { uploadUsersCsvFile } from "../middleware/upload.js";
import {
  getAllUsers,
  banUser,
  unbanUser,
  sendMessageToUser,
  toggleUserRole,
  toggleUserVerification,
  updateUserBiometricId,
  updateUserFlexiTime,
  getNextAbsenceForecast,
  importUsersFromCsv,
  getEmployeeDirectory,
  updateUserSalaryGrade
} from "../controllers/adminController.js";
import { updateUserOfficialTime } from "../controllers/officialTimeController.js";

import {
  createEmployee,
  getEmployeeFormOptions,
  importEmployees,
  dismissPasswordRequest,
  resetEmployeePassword,
  setUserRole
} from "../controllers/employeeOnboardingController.js";

const router = express.Router();

router.use(auth);

router.get("/users", adminOrHrOnly, getAllUsers);
router.get("/employees", adminOrHrOnly, getEmployeeDirectory);
router.get("/employees/options", adminOrHrOnly, getEmployeeFormOptions);
router.post("/employees", adminOrHrOnly, createEmployee);
router.post("/employees/import", adminOrHrOnly, importEmployees);
router.post("/users/import-csv", adminOrHrOnly, uploadUsersCsvFile.single("usersCsvFile"), importUsersFromCsv);
router.put("/users/:id/ban", adminOrHrOnly, banUser);
router.put("/users/:id/unban", adminOrHrOnly, unbanUser);
router.put("/users/:id/toggle-verify", adminOrHrOnly, toggleUserVerification);
router.put("/users/:id/biometric-id", adminOrHrOnly, updateUserBiometricId);
router.put("/users/:id/flexi-time", adminOrHrOnly, updateUserFlexiTime);
router.put("/users/:id/salary-grade", adminOrHrOnly, updateUserSalaryGrade);
router.put("/users/:id/official-time", adminOrHrOnly, updateUserOfficialTime);

router.use(adminOnly);

router.get("/forecasting/next-absence", getNextAbsenceForecast);
router.put("/users/:id/message", sendMessageToUser);
router.put("/users/:id/toggle-role", toggleUserRole);
// Only the admin changes roles and passwords (e.g. after a Forgot password request).
router.put("/users/:id/role", setUserRole);
router.put("/users/:id/reset-password", resetEmployeePassword);
router.put("/users/:id/dismiss-password-request", dismissPasswordRequest);

export default router;
