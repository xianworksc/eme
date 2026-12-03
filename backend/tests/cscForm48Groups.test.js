import test from "node:test";
import assert from "node:assert/strict";
import { buildCscForm48Groups } from "../utils/cscForm48Groups.js";

test("does not create a DTR for an employee with no monthly attendance records", () => {
  const groups = buildCscForm48Groups({
    employees: [{ id: 12, employeeBiometricId: "002", employeeName: "Riza F Sotto" }],
    records: [],
    yearMonth: "2026-04"
  });

  assert.deepEqual(groups, []);
});

test("creates an ID-labelled DTR for attendance with only an unmatched biometric ID", () => {
  const groups = buildCscForm48Groups({
    employees: [],
    records: [{ id: 3, employeeBiometricId: "002", attendanceDate: "2026-04-06", timeIn: "08:00" }],
    yearMonth: "2026-04"
  });

  assert.equal(groups.length, 1);
  assert.equal(groups[0].employeeName, "ID 002");
  assert.equal(groups[0].records.length, 1);
});

test("includes only employees with records when ID-only records are present", () => {
  const groups = buildCscForm48Groups({
    employees: [{ id: 12, employeeBiometricId: "002", employeeName: "Riza F Sotto" }],
    records: [
      { id: 3, employeeBiometricId: "002", matchedUserId: 12, attendanceDate: "2026-04-06" },
      { id: 4, employeeBiometricId: "999", attendanceDate: "2026-04-06" }
    ],
    yearMonth: "2026-04"
  });

  assert.equal(groups.length, 2);
  assert.equal(groups[0].records.length, 1);
  assert.equal(groups[1].employeeName, "ID 999");
});

test("omits registered employees with no records alongside employees with attendance", () => {
  const groups = buildCscForm48Groups({
    employees: [
      { id: 12, employeeBiometricId: "002", employeeName: "Riza F Sotto" },
      { id: 15, employeeBiometricId: "003", employeeName: "No Attendance" }
    ],
    records: [{ id: 3, employeeBiometricId: "002", matchedUserId: 12, attendanceDate: "2026-04-06" }],
    yearMonth: "2026-04"
  });

  assert.equal(groups.length, 1);
  assert.equal(groups[0].employeeName, "Riza F Sotto");
});
test("zero-padded device IDs land on the employee's named DTR", () => {
  const groups = buildCscForm48Groups({
    employees: [{ id: 12, employeeBiometricId: "2019", employeeName: "Aileen Magbanua" }],
    records: [
      { id: 1, employeeBiometricId: "002019", employeeName: "ID 002019", attendanceDate: "2026-04-06" },
      { id: 2, employeeBiometricId: "2019", matchedUserId: 12, attendanceDate: "2026-04-07" }
    ],
    yearMonth: "2026-04"
  });

  assert.equal(groups.length, 1);
  assert.equal(groups[0].employeeName, "Aileen Magbanua");
  assert.equal(groups[0].records.length, 2);
});

test("unlinked logs use the account name from the directory instead of the ID", () => {
  const groups = buildCscForm48Groups({
    employees: [],
    records: [{ id: 5, employeeBiometricId: "0077", employeeName: "ID 0077", attendanceDate: "2026-04-06" }],
    yearMonth: "2026-04",
    nameDirectory: [{ id: 1, employeeBiometricId: "77", employeeName: "Demo Administrator" }]
  });

  assert.equal(groups[0].employeeName, "Demo Administrator");
});

test("records linked to an account outside the export still print its name", () => {
  const groups = buildCscForm48Groups({
    employees: [],
    records: [{ id: 6, employeeBiometricId: "501", matchedUserId: 9, employeeName: "ID 501", attendanceDate: "2026-04-06" }],
    yearMonth: "2026-04",
    nameDirectory: [{ id: 9, employeeBiometricId: null, employeeName: "Rosa Fernandez" }]
  });

  assert.equal(groups[0].employeeName, "Rosa Fernandez");
});

test("a name from the uploaded file beats the ID placeholder", () => {
  const groups = buildCscForm48Groups({
    employees: [],
    records: [
      { id: 7, employeeBiometricId: "888", employeeName: "ID 888", attendanceDate: "2026-04-06" },
      { id: 8, employeeBiometricId: "888", employeeName: "Juan P. Rizal", attendanceDate: "2026-04-07" }
    ],
    yearMonth: "2026-04"
  });

  assert.equal(groups[0].employeeName, "Juan P. Rizal");
});

test("an account with a blank name falls back to a real name before the ID", () => {
  const groups = buildCscForm48Groups({
    employees: [{ id: 12, employeeBiometricId: "002", employeeName: "  " }],
    records: [{ id: 3, employeeBiometricId: "002", matchedUserId: 12, employeeName: "Riza F Sotto", attendanceDate: "2026-04-06" }],
    yearMonth: "2026-04"
  });

  assert.equal(groups[0].employeeName, "Riza F Sotto");
});
