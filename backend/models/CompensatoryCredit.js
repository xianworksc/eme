import { DataTypes } from "sequelize";
import sequelize from "../config/database.js";

// Compensatory Overtime Credit (COC) earned by one employee for authorized
// overtime on one day (CSC-DBM JC No. 2, s. 2004). The credit, the monthly /
// balance limits, use as CTO and lapse are computed from these rows by
// utils/serviceCredits.js, so editing or deleting a row recomputes everything.
const CompensatoryCredit = sequelize.define(
  "CompensatoryCredit",
  {
    userId: { type: DataTypes.INTEGER, allowNull: false },
    campus: { type: DataTypes.STRING, allowNull: true },
    // First day earned; for service credits entered as a date range, endDate
    // is the last day and days the number of days (1 day per day served).
    workDate: { type: DataTypes.DATEONLY, allowNull: false },
    endDate: { type: DataTypes.DATEONLY, allowNull: true },
    days: { type: DataTypes.DECIMAL(5, 2), allowNull: true },
    // workday (×1.0), rest_day or holiday (×1.5).
    dayType: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "workday" },
    hoursRendered: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
    // Office order / authority to render overtime ("" when the details
    // carry the reference).
    authority: { type: DataTypes.STRING(120), allowNull: false, defaultValue: "" },
    activity: { type: DataTypes.TEXT, allowNull: true },
    recordedBy: { type: DataTypes.INTEGER, allowNull: true },
    updatedBy: { type: DataTypes.INTEGER, allowNull: true }
  },
  {
    timestamps: true,
    indexes: [{ fields: ["userId", "workDate"] }, { fields: ["campus"] }]
  }
);

export default CompensatoryCredit;
