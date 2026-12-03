import { DataTypes } from "sequelize";
import sequelize from "../config/database.js";

/**
 * Generic key/value store for system-wide settings that an admin can change
 * (e.g. the UI theme used by every user of the system).
 */
const AppSetting = sequelize.define(
  "AppSetting",
  {
    key: {
      type: DataTypes.STRING(100),
      allowNull: false,
      unique: true
    },
    value: {
      type: DataTypes.TEXT,
      allowNull: true
    },
    updatedBy: {
      type: DataTypes.INTEGER,
      allowNull: true
    }
  },
  {
    tableName: "AppSettings",
    timestamps: true
  }
);

export default AppSetting;
