import express from "express";
import auth from "../middleware/authMiddleware.js";
import payrollPreparerOnly from "../middleware/payrollPreparerOnly.js";
import {
  createPayrollBatch,
  discardPayrollDrafts,
  getMyPayslip,
  getMyPayslips,
  getPayrollBatchRecords,
  previewPayrollBatch,
  releasePayrollBatch
} from "../controllers/payrollBatchController.js";
import {
  createEmployeeDeduction,
  deleteEmployeeDeduction,
  listDeductionEmployees,
  listEmployeeDeductions,
  updateEmployeeDeduction
} from "../controllers/employeeDeductionController.js";

const router = express.Router();

// Any signed-in employee: their own released payslips.
router.get("/my-payslips", auth, getMyPayslips);
router.get("/my-payslips/:id", auth, getMyPayslip);

// Batch payroll (monthly or half-month periods): admin, HR (own office) and accounting.
router.post("/batch/preview", auth, payrollPreparerOnly, previewPayrollBatch);
router.post("/batch", auth, payrollPreparerOnly, createPayrollBatch);
router.get("/batch/records", auth, payrollPreparerOnly, getPayrollBatchRecords);
router.post("/batch/release", auth, payrollPreparerOnly, releasePayrollBatch);
router.post("/batch/discard", auth, payrollPreparerOnly, discardPayrollDrafts);

// Standing deductions (loans and other authorized deductions) per employee.
router.get("/deductions/employees", auth, payrollPreparerOnly, listDeductionEmployees);
router.get("/deductions", auth, payrollPreparerOnly, listEmployeeDeductions);
router.post("/deductions", auth, payrollPreparerOnly, createEmployeeDeduction);
router.put("/deductions/:id", auth, payrollPreparerOnly, updateEmployeeDeduction);
router.delete("/deductions/:id", auth, payrollPreparerOnly, deleteEmployeeDeduction);

export default router;
