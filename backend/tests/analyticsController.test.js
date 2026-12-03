import test from "node:test";
import assert from "node:assert/strict";
import User from "../models/User.js";
import AttendanceRecord from "../models/AttendanceRecord.js";
import LeaveRecord from "../models/LeaveRecord.js";
import SalaryRecord from "../models/SalaryRecord.js";
import {
  ANALYTICS_ATTENDANCE_ATTRIBUTES,
  ANALYTICS_LEAVE_ATTRIBUTES,
  ANALYTICS_PAYROLL_ATTRIBUTES,
  ANALYTICS_USER_ATTRIBUTES
} from "../controllers/analyticsController.js";

// Selecting a column the model does not define fails at query time
// (e.g. Users has `timestamps: false`, so there is no createdAt).
const assertColumnsExist = (model, attributes) => {
  const missing = attributes.filter((name) => !model.getAttributes()[name]);
  assert.deepEqual(missing, [], `${model.name} has no column(s): ${missing.join(", ")}`);
};

test("dashboard analytics only selects columns that exist on each model", () => {
  assertColumnsExist(User, ANALYTICS_USER_ATTRIBUTES);
  assertColumnsExist(AttendanceRecord, ANALYTICS_ATTENDANCE_ATTRIBUTES);
  assertColumnsExist(LeaveRecord, ANALYTICS_LEAVE_ATTRIBUTES);
  assertColumnsExist(SalaryRecord, ANALYTICS_PAYROLL_ATTRIBUTES);
});
