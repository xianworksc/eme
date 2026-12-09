import { DataTypes } from "sequelize";
import sequelize from "../config/database.js";
import AttendanceRecord from "../models/AttendanceRecord.js";

/**
 * Adds the evening (PM) session punch columns to existing databases
 * (sequelize.sync() in safe mode does not add new columns).
 */
export const ensureAttendanceEveningColumns = async () => {
  const queryInterface = sequelize.getQueryInterface();
  const table = AttendanceRecord.getTableName();
  const columns = await queryInterface.describeTable(table);
  if (!columns.eveningTimeIn) await queryInterface.addColumn(table, "eveningTimeIn", { type: DataTypes.STRING, allowNull: true });
  if (!columns.eveningTimeOut) await queryInterface.addColumn(table, "eveningTimeOut", { type: DataTypes.STRING, allowNull: true });
};
