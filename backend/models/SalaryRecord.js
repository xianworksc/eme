import { DataTypes } from "sequelize";
import sequelize from "../config/database.js";
import { jsonTextColumn } from "../utils/jsonColumn.js";

const SalaryRecord = sequelize.define(
  "SalaryRecord",
  {
    employeeName: {
      type: DataTypes.STRING,
      allowNull: false
    },
    employeeBiometricId: {
      type: DataTypes.STRING,
      allowNull: true
    },
    employeeCategory: {
      type: DataTypes.ENUM("regular", "cos", "job_order"),
      allowNull: false,
      defaultValue: "regular"
    },
    salaryGrade: {
      type: DataTypes.STRING,
      allowNull: true
    },
    salaryGradeAmount: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    workingDays: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    presentDays: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    absentDays: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    holidayDays: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    },
    dailyRate: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    campus: {
      type: DataTypes.STRING,
      allowNull: false
    },
    payPeriodStart: {
      type: DataTypes.DATEONLY,
      allowNull: false
    },
    payPeriodEnd: {
      type: DataTypes.DATEONLY,
      allowNull: false
    },
    basicSalary: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false
    },
    allowance: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    // PERA paid on this payslip, kept apart from other allowances (e.g.
    // subsistence & laundry). Null on payslips made before PERA had its own
    // field; their `allowance` was the PERA.
    pera: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true,
      defaultValue: null
    },
    overtimeHours: {
      type: DataTypes.DECIMAL(8, 2),
      allowNull: false,
      defaultValue: 0
    },
    overtimeRate: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    overtimePay: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    taxDeduction: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    sssDeduction: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    gsisDeduction: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    philhealthDeduction: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    pagibigDeduction: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    otherDeduction: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    autoGovernmentDeductions: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true
    },
    // Per-employee choices (contribution mode, tax mode, EWT rate, PERA).
    deductionOptions: jsonTextColumn("deductionOptions"),
    // Bases, employee/employer shares and tax detail used for this payslip.
    deductionBreakdown: jsonTextColumn("deductionBreakdown"),
    // Loans and other standing deductions taken on this payslip
    // [{ deductionId, typeId, label, group, reference, amount }]; their total
    // is part of otherDeduction (the rest is a one-time "other" amount).
    deductionItems: jsonTextColumn("deductionItems"),
    // Standing deductions that could not be taken (net pay floor, or left
    // out by the reviewer), printed as undeducted obligations.
    undeductedItems: jsonTextColumn("undeductedItems"),
    // Government (employer) share of GSIS/PhilHealth/Pag-IBIG/SSS+EC.
    // Not deducted from the employee; kept for remittance reports.
    employerContribution: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0
    },
    grossSalary: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false
    },
    totalDeduction: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false
    },
    netSalary: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false
    },
    status: {
      type: DataTypes.ENUM("pending", "paid"),
      allowNull: false,
      defaultValue: "pending"
    },
    processedBy: {
      type: DataTypes.INTEGER,
      allowNull: false
    },
    // "monthly" (one payslip per month) or "semi_monthly" (1–15, 16–end).
    payFrequency: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "monthly"
    },
    // Employees only see a payslip in their account once it is released.
    payslipStatus: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "draft"
    },
    releasedAt: {
      type: DataTypes.DATE,
      allowNull: true
    },
    releasedBy: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    // Employee account the payslip belongs to (set by batch payroll/release).
    userId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    batchId: {
      type: DataTypes.STRING,
      allowNull: true
    },
    remarks: {
      type: DataTypes.TEXT,
      allowNull: true
    }
  },
  {
    timestamps: true
  }
);

export default SalaryRecord;
