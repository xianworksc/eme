import { DataTypes } from "sequelize";
import sequelize from "../config/database.js";

// Audit log of every face attendance try. The consecutive "failed" rows for a
// user on a given day drive the 3-attempt lock; a "success" or an HR/admin
// "reset" row clears it.
const FaceAttendanceAttempt = sequelize.define(
  "FaceAttendanceAttempt",
  {
    userId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    employeeBiometricId: {
      type: DataTypes.STRING,
      allowNull: true
    },
    employeeName: {
      type: DataTypes.STRING,
      allowNull: true
    },
    attemptDate: {
      type: DataTypes.DATEONLY,
      allowNull: false
    },
    attemptTime: {
      type: DataTypes.STRING,
      allowNull: false
    },
    result: {
      type: DataTypes.ENUM("success", "failed", "reset"),
      allowNull: false
    },
    // self = logged-in user, kiosk = shared attendance terminal
    source: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "self"
    },
    distance: {
      type: DataTypes.FLOAT,
      allowNull: true
    },
    punchSlot: {
      type: DataTypes.STRING,
      allowNull: true
    },
    attendanceRecordId: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    reason: {
      type: DataTypes.STRING,
      allowNull: true
    },
    performedBy: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    ipAddress: {
      type: DataTypes.STRING,
      allowNull: true
    }
  },
  {
    timestamps: true,
    indexes: [{ fields: ["userId", "attemptDate"] }]
  }
);

export default FaceAttendanceAttempt;
