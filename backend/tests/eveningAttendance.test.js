import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAttendanceRecord, punchesOf, validateOfficialTime, workedMinutesOf } from "../utils/officialTime.js";
import { SAMPLE_EMPLOYEES, samplePunches } from "../scripts/seedSampleEmployees.js";

const span = (from, to) => ({ in: from, out: to });
const rest = { morning: null, afternoon: null, evening: null };
const full = { morning: span("08:00", "12:00"), afternoon: span("13:00", "17:00"), evening: null };
const nightFriday = { morning: null, afternoon: span("13:00", "17:00"), evening: span("18:00", "22:00") };

test("evening punches count as worked time and as the last departure", () => {
  const record = { pmTimeIn: "13:00:00", pmTimeOut: "17:00:00", eveningTimeIn: "18:00:00", eveningTimeOut: "21:30:00" };
  assert.equal(workedMinutesOf(record), 4 * 60 + 3 * 60 + 30);
  assert.equal(punchesOf(record).departure, "21:30:00");
});

test("an afternoon + evening day is checked against that day's hours", () => {
  const { value } = validateOfficialTime({ days: [rest, full, full, full, full, nightFriday, rest] });
  // 2026-11-06 is a Friday: leaving at 21:30 instead of 22:00 is 30 minutes undertime.
  const result = evaluateAttendanceRecord(value, {
    attendanceDate: "2026-11-06", pmTimeIn: "13:00:00", pmTimeOut: "17:00:00", eveningTimeIn: "18:00:00", eveningTimeOut: "21:30:00"
  });
  assert.equal(result.undertimeMinutes, 30);
});

test("sample employees are valid and unique", () => {
  assert.equal(SAMPLE_EMPLOYEES.length, 10);
  assert.equal(new Set(SAMPLE_EMPLOYEES.map((employee) => employee.email)).size, 10);
  assert.equal(new Set(SAMPLE_EMPLOYEES.map((employee) => employee.biometricId)).size, 10);
  SAMPLE_EMPLOYEES.filter((employee) => employee.officialTime).forEach((employee) => {
    assert.equal(validateOfficialTime(employee.officialTime).error, undefined, employee.name);
  });
});

test("sample punches follow the schedule and are the same every run", () => {
  const { value } = validateOfficialTime({ days: [rest, full, full, full, full, nightFriday, rest] });
  assert.equal(samplePunches(value, "2026-11-08", "x"), null); // Sunday: rest day
  const friday = samplePunches(value, "2026-11-13", "5004");
  assert.deepEqual(samplePunches(value, "2026-11-13", "5004"), friday);
  if (friday) {
    assert.equal(friday.amTimeIn, undefined);
    assert.match(friday.eveningTimeOut, /^2[12]:\d{2}:00$/);
  }
});

test("upload: the 5th and 6th punches of a day become the evening (PM) session", async () => {
  const { assignDailyTimeSlots } = await import("../controllers/attendanceController.js");
  const four = assignDailyTimeSlots(["07:58", "12:01", "12:59", "17:03"]);
  assert.equal(four.pmTimeOut, "17:03:00");
  assert.equal(four.eveningTimeIn, null);
  assert.equal(four.timeOut, "17:03:00");
  const six = assignDailyTimeSlots(["07:58", "12:01", "12:59", "17:03", "18:00", "22:05"]);
  assert.equal(six.amTimeIn, "07:58:00");
  assert.equal(six.pmTimeOut, "17:03:00");
  assert.equal(six.eveningTimeIn, "18:00:00");
  assert.equal(six.eveningTimeOut, "22:05:00");
  assert.equal(six.timeOut, "22:05:00");
  const five = assignDailyTimeSlots(["07:58", "12:01", "12:59", "17:03", "18:00"]);
  assert.equal(five.eveningTimeIn, "18:00:00");
  assert.equal(five.eveningTimeOut, null);
});
