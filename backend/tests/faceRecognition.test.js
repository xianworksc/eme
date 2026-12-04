import test from "node:test";
import assert from "node:assert/strict";
import {
  DESCRIPTOR_LENGTH,
  bestDistance,
  findDuplicateFace,
  getAttendanceClock,
  getRecordPunches,
  isDuplicatePunch,
  isFaceMatch,
  normalizeDescriptor,
  normalizeEnrollmentDescriptors,
  resolvePunchSlot,
  summarizeAttempts
} from "../utils/faceRecognition.js";
import { assignDailyTimeSlots } from "../controllers/attendanceController.js";

// Deterministic pseudo-random descriptor for a "person" seed.
const face = (seed, noise = 0) => {
  let state = seed * 9301 + 49297;
  const next = () => {
    state = (state * 9301 + 49297) % 233280;
    return state / 233280;
  };
  return Array.from({ length: DESCRIPTOR_LENGTH }, (_, index) => {
    const base = (next() - 0.5) * 0.3;
    const jitter = noise ? Math.sin(index * 12.9898 + noise) * noise : 0;
    return base + jitter;
  });
};

test("normalizeDescriptor rejects malformed input", () => {
  assert.equal(normalizeDescriptor(null), null);
  assert.equal(normalizeDescriptor([1, 2, 3]), null);
  assert.equal(normalizeDescriptor(new Array(DESCRIPTOR_LENGTH).fill(0)), null);
  assert.equal(normalizeDescriptor(new Array(DESCRIPTOR_LENGTH).fill("x")), null);
  assert.equal(normalizeDescriptor(face(1)).length, DESCRIPTOR_LENGTH);
});

test("enrollment needs 3 consistent samples", () => {
  assert.ok(normalizeEnrollmentDescriptors(undefined).error);
  assert.ok(normalizeEnrollmentDescriptors([face(1), face(1, 0.01)]).error);
  assert.ok(normalizeEnrollmentDescriptors([face(1), face(1, 0.01), face(2)]).error, "mixed people are rejected");
  const ok = normalizeEnrollmentDescriptors([face(1), face(1, 0.01), face(1, 0.02)]);
  assert.equal(ok.error, undefined);
  assert.equal(ok.descriptors.length, 3);
});

test("same person matches, different person does not", () => {
  const enrolled = [face(1), face(1, 0.01), face(1, 0.015)];
  assert.equal(isFaceMatch(enrolled, face(1, 0.02)).match, true);
  assert.equal(isFaceMatch(enrolled, face(7)).match, false);
  assert.equal(bestDistance([], face(1)), Infinity);
});

test("duplicate face detection ignores the user themselves", () => {
  const users = [
    { id: 1, faceDescriptors: JSON.stringify([face(1)]) },
    { id: 2, faceDescriptors: JSON.stringify([face(2)]) },
    { id: 3, faceDescriptors: null }
  ];
  assert.equal(findDuplicateFace(users, [face(1, 0.01)])?.user.id, 1);
  assert.equal(findDuplicateFace(users, [face(1, 0.01)], { excludeUserId: 1 }), null);
  assert.equal(findDuplicateFace(users, [face(9)]), null);
});

test("three consecutive failures lock; success or reset clears", () => {
  const f = { result: "failed" };
  const s = { result: "success" };
  const r = { result: "reset" };

  assert.deepEqual(summarizeAttempts([]), { failedAttempts: 0, attemptsRemaining: 3, maxAttempts: 3, locked: false });
  assert.equal(summarizeAttempts([f, f]).attemptsRemaining, 1);
  assert.equal(summarizeAttempts([f, f, f]).locked, true);
  assert.equal(summarizeAttempts([f, f, f, f]).failedAttempts, 3);
  assert.equal(summarizeAttempts([f, f, s, f]).attemptsRemaining, 2);
  assert.equal(summarizeAttempts([f, f, f, r]).locked, false);
  assert.equal(summarizeAttempts([f, f, f, r, f, f, f]).locked, true);
});

test("punch helpers", () => {
  const record = { amTimeIn: "08:01:00", amTimeOut: "12:00:00", noonTimeOut: "12:00:00", timeIn: "08:01:00", timeOut: "12:00:00" };
  assert.deepEqual(getRecordPunches(record), ["08:01:00", "12:00:00"]);
  assert.deepEqual(getRecordPunches(null), []);
  assert.equal(isDuplicatePunch(["08:01:00"], "08:01:30"), true);
  assert.equal(isDuplicatePunch(["08:01:00"], "08:05:00"), false);

  const morning = assignDailyTimeSlots(["07:55:10"]);
  assert.equal(resolvePunchSlot(morning, "07:55:10"), "amTimeIn");

  const afternoon = assignDailyTimeSlots(["07:55:10", "17:02:00"]);
  assert.equal(resolvePunchSlot(afternoon, "17:02:00"), "pmTimeOut");

  const full = assignDailyTimeSlots(["07:55:10", "12:00:00", "12:58:00", "17:02:00"]);
  assert.equal(resolvePunchSlot(full, "12:58:00"), "pmTimeIn");
});

test("attendance clock uses the configured timezone", () => {
  const clock = getAttendanceClock(new Date("2026-12-04T16:30:00Z"), "Asia/Manila");
  assert.deepEqual(clock, { date: "2026-12-05", time: "00:30:00" });
});
