import { DataTypes } from "sequelize";
import sequelize from "../config/database.js";
import User from "./User.js";

const LeaveRecord = sequelize.define("LeaveRecord", {
  userId: {
    type: DataTypes.INTEGER,
    allowNull: false
  },
  campus: {
    type: DataTypes.STRING,
    allowNull: false
  },
  leaveType: {
    // "cto" = compensatory time-off, paid from the COC balance (utils/serviceCredits.js).
    // "wellness" = wellness leave, 5 days a year (utils/wellnessLeave.js).
    type: DataTypes.ENUM("annual", "sick", "emergency", "maternity", "paternity", "other", "cto", "wellness"),
    allowNull: false
  },
  startDate: {
    type: DataTypes.DATEONLY,
    allowNull: false
  },
  endDate: {
    type: DataTypes.DATEONLY,
    allowNull: false
  },
  status: {
    type: DataTypes.ENUM("pending", "approved", "rejected"),
    allowNull: false,
    defaultValue: "approved"
  },
  payType: {
    type: DataTypes.ENUM("with_pay", "without_pay"),
    allowNull: false,
    defaultValue: "with_pay"
  },
  startDayFraction: {
    type: DataTypes.DECIMAL(3, 2),
    allowNull: false,
    defaultValue: 1
  },
  endDayFraction: {
    type: DataTypes.DECIMAL(3, 2),
    allowNull: false,
    defaultValue: 1
  },
  reason: {
    type: DataTypes.TEXT,
    allowNull: true
  },
  recordedBy: {
    type: DataTypes.INTEGER,
    allowNull: false
  }
}, {
  timestamps: true,
  indexes: [
    { fields: ["userId", "startDate", "endDate"] },
    { fields: ["campus", "status"] }
  ]
});

LeaveRecord.belongsTo(User, { foreignKey: "userId", as: "employee" });

export default LeaveRecord;
