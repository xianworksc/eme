import { DataTypes } from "sequelize";

// TEXT column that stores a JSON object and reads back as an object.
export const jsonTextColumn = (name) => ({
  type: DataTypes.TEXT,
  allowNull: true,
  get() {
    const raw = this.getDataValue(name);
    if (raw === null || raw === undefined || raw === "") return null;
    if (typeof raw === "object") return raw;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },
  set(value) {
    this.setDataValue(name, value === null || value === undefined ? null : typeof value === "string" ? value : JSON.stringify(value));
  }
});
