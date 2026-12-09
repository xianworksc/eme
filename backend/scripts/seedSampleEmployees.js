/**
 * Adds 10 sample employees (and sample attendance) for demos and testing.
 *
 *   cd backend
 *   node scripts/seedSampleEmployees.js                     # employees + attendance, random passwords
 *   node scripts/seedSampleEmployees.js --password=Secret#1 # same password for every sample account
 *   node scripts/seedSampleEmployees.js --no-attendance     # employees only
 *   node scripts/seedSampleEmployees.js --remove            # delete the sample employees and their sample attendance
 *
 * Uses the database in backend/.env. Safe to run more than once: employees
 * whose email or employee ID already exists are skipped, and attendance is
 * only added for days that have no record yet. Nothing else is changed.
 *
 * Sample attendance covers the previous month and the current month up to
 * today, following each employee's official time (with a little variation,
 * a few late arrivals, early departures and absences).
 */
import bcrypt from "bcryptjs";
import { Op } from "sequelize";
import sequelize from "../config/database.js";
import User from "../models/User.js";
import AttendanceRecord from "../models/AttendanceRecord.js";
import { buildUserAttributes, generateTemporaryPassword, validateEmployeeInput } from "../utils/employeeOnboarding.js";
import { ensureAttendanceEveningColumns } from "../utils/attendanceSchema.js";
import { DAY_PERIODS, validateOfficialTime, weeklyTimetable, parseClock, DEFAULT_OFFICIAL_TIME } from "../utils/officialTime.js";

export const SAMPLE_SOURCE = "sample-data";
const DOMAIN = "bongabong.gov.ph";

const day = (morning, afternoon, evening = null) => ({ morning, afternoon, evening });
const span = (from, to) => ({ in: from, out: to });
const REST = day(null, null);
const FULL = day(span("08:00", "12:00"), span("13:00", "17:00"));

export const SAMPLE_EMPLOYEES = [
  { name: "Juan Dela Cruz", email: "juan.delacruz", biometricId: "5001", office: "mayor's office", category: "regular", position: "Administrative Officer IV", salaryGrade: 15, salaryStep: 2 },
  { name: "Ana Lim Villanueva", email: "ana.villanueva", biometricId: "5002", office: "treasurer", category: "regular", position: "Revenue Collection Clerk II", salaryGrade: 7, salaryStep: 3 },
  { name: "Mark Anthony Garcia", email: "mark.garcia", biometricId: "5003", office: "meo", category: "regular", position: "Engineer II", salaryGrade: 16, salaryStep: 1,
    // Compressed work week: Monday to Thursday, 7:00 AM – 6:00 PM.
    officialTime: { arrangement: "compressed", workDays: [1, 2, 3, 4], timeIn: "07:00", timeOut: "18:00", breakStart: "12:00", breakEnd: "13:00", graceMinutes: 0 } },
  { name: "Liza Ramos", email: "liza.ramos", biometricId: "5004", office: "mswdo", category: "regular", position: "Social Welfare Officer I", salaryGrade: 11, salaryStep: 1,
    // Afternoon and evening duty on Fridays, half day on Saturdays.
    officialTime: { arrangement: "custom", graceMinutes: 5, days: [REST, FULL, FULL, FULL, FULL, day(null, span("13:00", "17:00"), span("18:00", "22:00")), day(span("08:00", "12:00"), null)] } },
  { name: "Ramon Aquino", email: "ramon.aquino", biometricId: "5005", office: "gso", category: "job_order", position: "Utility Worker" },
  { name: "Grace Fernandez", email: "grace.fernandez", biometricId: "5006", office: "budget", category: "regular", position: "Budget Officer II", salaryGrade: 15, salaryStep: 1 },
  { name: "Paolo Castillo", email: "paolo.castillo", biometricId: "5007", office: "mao", category: "cos", position: "Agricultural Technician" },
  { name: "Joy Dimaculangan", email: "joy.dimaculangan", biometricId: "5008", office: "mcr", category: "regular", position: "Registration Officer I", salaryGrade: 11, salaryStep: 2 },
  { name: "Noel Santiago", email: "noel.santiago", biometricId: "5009", office: "tourism", category: "job_order", position: "Tourism Aide",
    // Weekends included (tourist season): Wednesday to Sunday.
    officialTime: { arrangement: "custom", workDays: [0, 3, 4, 5, 6], timeIn: "08:00", timeOut: "17:00", breakStart: "12:00", breakEnd: "13:00", graceMinutes: 0 } },
  { name: "Kristine Mae Torres", email: "kristine.torres", biometricId: "5010", office: "accounting", category: "regular", position: "Accounting Clerk III", salaryGrade: 8, salaryStep: 1 }
].map((employee) => ({ ...employee, email: `${employee.email}@${DOMAIN}` }));

/* ---- Deterministic pseudo-random numbers (same data every run) ---- */
const seededRandom = (seedText) => {
  let seed = [...seedText].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 2166136261);
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const between = (random, min, max) => Math.round(min + random() * (max - min));
const clock = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00`;
const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/**
 * Punches of one day for a schedule, or null for an absence / rest day.
 * Periods map to the record fields: morning → AM, afternoon → PM (afternoon),
 * evening → evening.
 */
export const samplePunches = (schedule, key, seedText) => {
  const weekday = new Date(`${key}T00:00:00Z`).getUTCDay();
  const entry = weeklyTimetable(schedule)[weekday];
  const periods = DAY_PERIODS.filter((period) => entry?.[period]);
  if (!periods.length) return null;
  const random = seededRandom(`${seedText}:${key}`);
  if (random() < 0.05) return null; // ~1 absence a month
  const late = random() < 0.12; // occasionally late
  const leavesEarly = random() < 0.08; // occasionally leaves early
  const fields = { morning: ["amTimeIn", "amTimeOut"], afternoon: ["pmTimeIn", "pmTimeOut"], evening: ["eveningTimeIn", "eveningTimeOut"] };
  const record = {};
  periods.forEach((period, index) => {
    const start = parseClock(entry[period].in);
    const end = parseClock(entry[period].out);
    const first = index === 0;
    const last = index === periods.length - 1;
    const arrival = first && late ? start + between(random, 8, 35) : start - between(random, 0, 12);
    const departure = last && leavesEarly ? end - between(random, 15, 60) : end + between(random, 0, 10);
    record[fields[period][0]] = clock(arrival);
    record[fields[period][1]] = clock(departure);
  });
  record.noonTimeOut = record.amTimeOut || null;
  record.noonTimeIn = record.pmTimeIn || null;
  const punches = [record.amTimeIn, record.amTimeOut, record.pmTimeIn, record.pmTimeOut, record.eveningTimeIn, record.eveningTimeOut].filter(Boolean);
  record.timeIn = punches[0];
  record.timeOut = punches[punches.length - 1];
  return record;
};

const argValue = (name) => {
  const match = process.argv.find((arg) => arg.startsWith(`--${name}=`));
  return match ? match.slice(name.length + 3) : null;
};

const removeSamples = async () => {
  const users = await User.findAll({ where: { email: SAMPLE_EMPLOYEES.map((employee) => employee.email) } });
  const removedRecords = await AttendanceRecord.destroy({
    where: { sourceFileName: SAMPLE_SOURCE, employeeBiometricId: SAMPLE_EMPLOYEES.map((employee) => employee.biometricId) }
  });
  await User.destroy({ where: { id: users.map((user) => user.id) } });
  console.log(`Removed ${users.length} sample employee(s) and ${removedRecords} sample attendance record(s).`);
};

const addSamples = async () => {
  const fixedPassword = argValue("password");
  const withAttendance = !process.argv.includes("--no-attendance");
  const admin = await User.findOne({ where: { role: "admin" }, order: [["id", "ASC"]] });
  const requester = { role: "admin" };
  const created = [];
  const skipped = [];

  for (const sample of SAMPLE_EMPLOYEES) {
    const existing = await User.findOne({ where: { [Op.or]: [{ email: sample.email }, { employeeBiometricId: sample.biometricId }] } });
    if (existing) {
      skipped.push(`${sample.name} (${existing.email === sample.email ? "email" : "employee ID"} already exists)`);
      continue;
    }
    const { value, errors } = validateEmployeeInput(sample, requester);
    if (errors.length) {
      skipped.push(`${sample.name}: ${errors.join(" ")}`);
      continue;
    }
    const password = fixedPassword || generateTemporaryPassword();
    const attributes = buildUserAttributes(value, { passwordHash: await bcrypt.hash(password, 10), createdBy: admin?.id || null });
    if (sample.officialTime) {
      const { value: schedule, error } = validateOfficialTime(sample.officialTime);
      if (error) throw new Error(`${sample.name}: ${error}`);
      attributes.officialTime = JSON.stringify(schedule);
    }
    const user = await User.create(attributes);
    created.push({ user, password });
  }

  console.log(`\nCreated ${created.length} sample employee(s).`);
  if (created.length) {
    console.table(created.map(({ user, password }) => ({ name: user.CompleteName, email: user.email, password, office: user.campus, category: user.employeeCategory })));
  }
  if (skipped.length) console.log(`Skipped:\n  - ${skipped.join("\n  - ")}`);

  if (!withAttendance) return;
  if (!admin) {
    console.log("No admin account found; sample attendance needs one as the uploader. Skipped attendance.");
    return;
  }

  // Previous month through today, for every sample employee in the database.
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const users = await User.findAll({ where: { email: SAMPLE_EMPLOYEES.map((employee) => employee.email) } });
  const existing = await AttendanceRecord.findAll({
    where: { employeeBiometricId: users.map((user) => user.employeeBiometricId), attendanceDate: { [Op.gte]: dateKey(start) } },
    attributes: ["employeeBiometricId", "attendanceDate"]
  });
  const taken = new Set(existing.map((record) => `${record.employeeBiometricId}::${String(record.attendanceDate).slice(0, 10)}`));
  const rows = [];
  for (const user of users) {
    let schedule = DEFAULT_OFFICIAL_TIME;
    if (user.officialTime) schedule = validateOfficialTime(JSON.parse(user.officialTime)).value || DEFAULT_OFFICIAL_TIME;
    for (let date = new Date(start); date <= today; date.setDate(date.getDate() + 1)) {
      const key = dateKey(date);
      if (taken.has(`${user.employeeBiometricId}::${key}`)) continue;
      const punches = samplePunches(schedule, key, user.employeeBiometricId);
      if (!punches) continue;
      rows.push({
        employeeBiometricId: user.employeeBiometricId,
        employeeName: user.CompleteName,
        attendanceDate: key,
        ...punches,
        sourceFileName: SAMPLE_SOURCE,
        matchedUserId: user.id,
        uploadedBy: admin.id
      });
    }
  }
  if (rows.length) await AttendanceRecord.bulkCreate(rows);
  console.log(`Added ${rows.length} sample attendance record(s) from ${dateKey(start)} to ${dateKey(today)}.`);
};

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  try {
    await sequelize.authenticate();
    await sequelize.sync();
    await ensureAttendanceEveningColumns();
    if (process.argv.includes("--remove")) await removeSamples();
    else await addSamples();
  } catch (err) {
    console.error("Sample data failed:", err.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
}
