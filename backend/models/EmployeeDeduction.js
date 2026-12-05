import { DataTypes } from "sequelize";
import sequelize from "../config/database.js";

// A standing salary deduction of one employee (usually a loan amortization
// from an Authority to Deduct): taken from every payslip from startMonth to
// endMonth (or until ended). See utils/payslipDeductions.js.
const EmployeeDeduction = sequelize.define(
  "EmployeeDeduction",
  {
    employeeBiometricId: { type: DataTypes.STRING, allowNull: false },
    employeeName: { type: DataTypes.STRING, allowNull: true },
    campus: { type: DataTypes.STRING, allowNull: true },
    // Deduction type id from the payslip settings (e.g. gsis_mpl).
    typeId: { type: DataTypes.STRING(40), allowNull: false },
    // Loan / account number from the lender.
    reference: { type: DataTypes.STRING(80), allowNull: true },
    monthlyAmount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 },
    // First and last month deducted ("YYYY-MM"); no end month = until ended.
    startMonth: { type: DataTypes.STRING(7), allowNull: false },
    endMonth: { type: DataTypes.STRING(7), allowNull: true },
    // When the obligation was incurred (Authority to Deduct); sets the order
    // in which non-GSIS/Pag-IBIG deductions are taken.
    dateIncurred: { type: DataTypes.DATEONLY, allowNull: true },
    active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    remarks: { type: DataTypes.STRING(300), allowNull: true },
    createdBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true }
  },
  {
    timestamps: true,
    indexes: [{ fields: ["employeeBiometricId"] }]
  }
);

export default EmployeeDeduction;
