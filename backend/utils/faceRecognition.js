// Face recognition helpers shared by registration and face attendance.
//
// The browser (face-api.js) turns a face into a 128-number "descriptor"; two
// descriptors of the same person are close in euclidean distance. Matching is
// always done here on the server so the client never decides whether a face
// "passed" on its own.

export const DESCRIPTOR_LENGTH = 128;
export const MIN_ENROLL_SAMPLES = 3;
export const MAX_ENROLL_SAMPLES = 5;
export const MAX_FAILED_ATTEMPTS = 3;
export const MAX_DAILY_PUNCHES = 4;
export const DUPLICATE_PUNCH_WINDOW_SECONDS = 60;

// face-api.js recommends 0.6; 0.5 is stricter and better for attendance.
export const getMatchThreshold = () => {
  const configured = Number(process.env.FACE_MATCH_THRESHOLD);
  return Number.isFinite(configured) && configured > 0 && configured < 1.5 ? configured : 0.5;
};

/** Validates one descriptor; returns a plain number array or null. */
export const normalizeDescriptor = (value) => {
  if (!Array.isArray(value) || value.length !== DESCRIPTOR_LENGTH) {
    return null;
  }

  const numbers = value.map(Number);

  if (numbers.some((number) => !Number.isFinite(number) || Math.abs(number) > 10)) {
    return null;
  }

  // An all-zero (or constant) vector is not a real face.
  const magnitude = Math.sqrt(numbers.reduce((sum, number) => sum + number * number, 0));
  if (magnitude < 0.1) {
    return null;
  }

  return numbers.map((number) => Math.round(number * 1e6) / 1e6);
};

/** Validates the samples captured at registration. */
export const normalizeEnrollmentDescriptors = (value) => {
  if (!Array.isArray(value)) {
    return { error: "Face registration is required. Please capture your face." };
  }

  if (value.length < MIN_ENROLL_SAMPLES) {
    return { error: `Please capture at least ${MIN_ENROLL_SAMPLES} face samples.` };
  }

  if (value.length > MAX_ENROLL_SAMPLES) {
    return { error: `At most ${MAX_ENROLL_SAMPLES} face samples are allowed.` };
  }

  const descriptors = value.map(normalizeDescriptor);

  if (descriptors.some((descriptor) => !descriptor)) {
    return { error: "Invalid face data. Please capture your face again." };
  }

  // All samples must belong to the same person (guards against swapping faces
  // between captures).
  const threshold = getMatchThreshold() + 0.1;
  for (let i = 0; i < descriptors.length; i += 1) {
    for (let j = i + 1; j < descriptors.length; j += 1) {
      if (euclideanDistance(descriptors[i], descriptors[j]) > threshold) {
        return { error: "The face samples do not look like the same person. Please capture again in good lighting." };
      }
    }
  }

  return { descriptors };
};

export const euclideanDistance = (left, right) => {
  let sum = 0;
  for (let index = 0; index < left.length; index += 1) {
    const diff = left[index] - right[index];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
};

export const parseStoredDescriptors = (rawValue) => {
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = typeof rawValue === "string" ? JSON.parse(rawValue) : rawValue;
    return Array.isArray(parsed) ? parsed.map(normalizeDescriptor).filter(Boolean) : [];
  } catch {
    return [];
  }
};

/** Smallest distance between a probe and any enrolled sample (Infinity if none). */
export const bestDistance = (storedDescriptors, probe) => {
  if (!probe || !Array.isArray(storedDescriptors) || storedDescriptors.length === 0) {
    return Infinity;
  }

  // Compare against each sample and against their average (more stable).
  const mean = storedDescriptors[0].map((_, index) => (
    storedDescriptors.reduce((sum, descriptor) => sum + descriptor[index], 0) / storedDescriptors.length
  ));

  return Math.min(...[...storedDescriptors, mean].map((descriptor) => euclideanDistance(descriptor, probe)));
};

export const isFaceMatch = (storedDescriptors, probe, threshold = getMatchThreshold()) => {
  const distance = bestDistance(storedDescriptors, probe);
  return { match: distance <= threshold, distance };
};

/**
 * Finds another user already enrolled with the same face.
 * `users` is a list of { id, faceDescriptors }.
 */
export const findDuplicateFace = (users, descriptors, { excludeUserId = null, threshold = getMatchThreshold() } = {}) => {
  let best = null;

  for (const user of users || []) {
    if (excludeUserId !== null && Number(user.id) === Number(excludeUserId)) continue;
    const stored = parseStoredDescriptors(user.faceDescriptors);
    if (stored.length === 0) continue;

    const distance = Math.min(...descriptors.map((descriptor) => bestDistance(stored, descriptor)));
    if (distance <= threshold && (!best || distance < best.distance)) {
      best = { user, distance };
    }
  }

  return best;
};

/**
 * Attempt-lock state for one user on one day. `attempts` are that day's rows
 * ordered oldest → newest with a `result` of success | failed | reset.
 * A success or an HR/admin reset clears the consecutive-failure counter.
 */
export const summarizeAttempts = (attempts, maxFailed = MAX_FAILED_ATTEMPTS) => {
  let consecutiveFailures = 0;

  for (const attempt of attempts || []) {
    if (attempt.result === "failed") {
      consecutiveFailures += 1;
    } else if (attempt.result === "success" || attempt.result === "reset") {
      consecutiveFailures = 0;
    }
  }

  const failedAttempts = Math.min(consecutiveFailures, maxFailed);

  return {
    failedAttempts,
    attemptsRemaining: Math.max(0, maxFailed - failedAttempts),
    maxAttempts: maxFailed,
    locked: consecutiveFailures >= maxFailed
  };
};

/** Date (YYYY-MM-DD) and time (HH:MM:SS) "now" in the attendance timezone. */
export const getAttendanceClock = (date = new Date(), timeZone = process.env.ATTENDANCE_TIMEZONE || "Asia/Manila") => {
  let parts;

  try {
    parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23"
    }).formatToParts(date);
  } catch {
    parts = new Intl.DateTimeFormat("en-CA", {
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
    }).formatToParts(date);
  }

  const get = (type) => parts.find((part) => part.type === type)?.value || "00";

  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}:${get("second")}`
  };
};

const toSeconds = (value) => {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(value || "").trim());
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0);
};

const PUNCH_FIELDS = ["amTimeIn", "amTimeOut", "noonTimeOut", "pmTimeIn", "noonTimeIn", "pmTimeOut", "timeIn", "timeOut"];

/** Distinct punch times already stored on an attendance record, sorted. */
export const getRecordPunches = (record) => {
  if (!record) return [];
  const values = PUNCH_FIELDS.map((field) => record[field]).filter(Boolean);
  const unique = [...new Set(values.map((value) => {
    const seconds = toSeconds(value);
    return seconds === null ? null : seconds;
  }).filter((seconds) => seconds !== null && seconds > 0))];

  return unique.sort((a, b) => a - b).map((seconds) => {
    const hour = String(Math.floor(seconds / 3600)).padStart(2, "0");
    const minute = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
    const second = String(seconds % 60).padStart(2, "0");
    return `${hour}:${minute}:${second}`;
  });
};

/** True when `time` is within the duplicate window of an existing punch. */
export const isDuplicatePunch = (existingPunches, time, windowSeconds = DUPLICATE_PUNCH_WINDOW_SECONDS) => {
  const seconds = toSeconds(time);
  return (existingPunches || []).some((punch) => Math.abs(toSeconds(punch) - seconds) < windowSeconds);
};

export const SLOT_LABELS = {
  amTimeIn: "AM time in",
  amTimeOut: "AM time out",
  pmTimeIn: "PM time in",
  pmTimeOut: "PM time out"
};

/** Which slot the new punch landed in after slots were re-assigned. */
export const resolvePunchSlot = (slots, time) => {
  for (const key of ["amTimeIn", "amTimeOut", "pmTimeIn", "pmTimeOut"]) {
    if (slots[key] === time) {
      return key;
    }
  }
  return null;
};
