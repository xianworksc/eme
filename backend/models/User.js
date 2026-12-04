import { DataTypes } from "sequelize";
import sequelize from "../config/database.js";

const User = sequelize.define(
  "User",
  {
    email: {
      type: DataTypes.STRING,
      allowNull: false,
      unique: true
    },
    CompleteName: {
      type: DataTypes.STRING,
      allowNull: false
    },
    employeeBiometricId: {
      type: DataTypes.STRING,
      allowNull: true,
      unique: true
    },
    contactNumber: {
      type: DataTypes.STRING,
      allowNull: true
    },
    emergencyContact: {
      type: DataTypes.STRING,
      allowNull: true
    },
    department: {
      type: DataTypes.STRING,
      allowNull: true
    },
    position: {
      type: DataTypes.STRING,
      allowNull: true
    },
    employeeCategory: {
      type: DataTypes.ENUM("regular", "cos", "job_order"),
      allowNull: true
    },
    shiftSchedule: {
      type: DataTypes.STRING,
      allowNull: true
    },
    flexiTime: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    // Philippine government Salary Grade (1–33) and Step (1–8) assigned by
    // HR/admin; priced from utils/salarySchedule.js for payroll.
    // Personal official time (JSON, see utils/officialTime.js). Null means
    // the employee follows the office schedule / system default.
    officialTime: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    salaryGrade: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    salaryStep: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    salaryGradeUpdatedAt: {
      type: DataTypes.DATE,
      allowNull: true
    },
    salaryGradeUpdatedBy: {
      type: DataTypes.INTEGER,
      allowNull: true
    },
    campus: {
      type: DataTypes.STRING,
      allowNull: false
    },  
    college: {
      type: DataTypes.STRING,
      allowNull: false
    },  
    role: {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "staff"
    },
    password: {
      type: DataTypes.STRING,
      allowNull: false
    },
    token: {
      type: DataTypes.STRING,
      allowNull: true
    },
    profilePicturePath: {
      type: DataTypes.STRING,
      allowNull: true
    },
    isBanned: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    banReason: {
      type: DataTypes.STRING,
      allowNull: true
    },
    lastAdminMessage: {
      type: DataTypes.STRING,
      allowNull: true
    },
    lastMessageAt: {
      type: DataTypes.DATE,
      allowNull: true
    },
    verified: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    },
    // Face recognition enrollment: JSON array of 128-number descriptors
    // (see utils/faceRecognition.js). Never send this to the client.
    faceDescriptors: {
      type: DataTypes.TEXT("medium"),
      allowNull: true
    },
    faceRegisteredAt: {
      type: DataTypes.DATE,
      allowNull: true
    }
  },
  {
    timestamps: false
  }
);

export default User;