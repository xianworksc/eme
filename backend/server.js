import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import { DataTypes } from "sequelize";
import authRoutes from "./routes/authRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import attendanceRoutes from "./routes/attendanceRoutes.js";
import accountingRoutes from "./routes/accountingRoutes.js";
import payrollRoutes from "./routes/payrollRoutes.js";
import leaveRoutes from "./routes/leaveRoutes.js";
import settingsRoutes from "./routes/settingsRoutes.js";
import salaryGradeRoutes from "./routes/salaryGradeRoutes.js";
import officialTimeRoutes from "./routes/officialTimeRoutes.js";
import deductionSettingsRoutes from "./routes/deductionSettingsRoutes.js";
import analyticsRoutes from "./routes/analyticsRoutes.js";
import serviceCreditRoutes from "./routes/serviceCreditRoutes.js";
import sequelize from "./config/database.js";
import { ensureAttendanceEveningColumns } from "./utils/attendanceSchema.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configuredFrontendOrigin = String(process.env.FRONTEND_ORIGIN || "").trim();
const configuredLanIp = String(process.env.LAN_IP || "").trim();

const allowedOrigins = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173"
]);

if (configuredFrontendOrigin) {
  allowedOrigins.add(configuredFrontendOrigin);
}

if (configuredLanIp) {
  allowedOrigins.add(`http://${configuredLanIp}:5173`);
}

const isPrivateLanHost = (host) => {
  return (
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(host)
  );
};

const corsOriginHandler = (origin, callback) => {
  if (!origin) {
    callback(null, true);
    return;
  }

  if (allowedOrigins.has(origin)) {
    callback(null, true);
    return;
  }

  try {
    const url = new URL(origin);
    const isAllowedPort = url.port === "5173" || url.port === "4173";

    if (isAllowedPort && isPrivateLanHost(url.hostname)) {
      callback(null, true);
      return;
    }
  } catch {
  }

  callback(new Error("Not allowed by CORS"));
};

const app = express();

/* ENABLE CORS */
app.use(cors({
  origin: corsOriginHandler,
  credentials: true,
  methods: ["GET","POST","PUT","DELETE"],
  allowedHeaders: ["Content-Type","Authorization"]
}));

// Batch employee uploads send their rows as JSON.
app.use(express.json({ limit: "5mb" }));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

/* ROUTES */
app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/accounting", accountingRoutes);
app.use("/api/payroll", payrollRoutes);
app.use("/api/leaves", leaveRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/salary-grades", salaryGradeRoutes);
app.use("/api/official-time", officialTimeRoutes);
app.use("/api/deduction-settings", deductionSettingsRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/service-credits", serviceCreditRoutes);

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ message: "File too large." });
    }

    return res.status(400).json({ message: err.message || "Upload error." });
  }

  if (err) {
    return res.status(400).json({ message: err.message || "Request failed." });
  }

  next();
});

const PORT = process.env.PORT || 3001;

const ensureSalaryRecordColumns = async () => {
  const queryInterface = sequelize.getQueryInterface();
  const tableName = "SalaryRecords";

  let columns;

  try {
    columns = await queryInterface.describeTable(tableName);
  } catch {
    return;
  }

  const missingColumns = [
    {
      name: "employeeCategory",
      definition: {
        type: DataTypes.ENUM("regular", "cos", "job_order"),
        allowNull: false,
        defaultValue: "regular"
      }
    },
    {
      name: "salaryGrade",
      definition: {
        type: DataTypes.STRING,
        allowNull: true
      }
    },
    {
      name: "salaryGradeAmount",
      definition: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0
      }
    },
    {
      name: "workingDays",
      definition: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      }
    },
    {
      name: "presentDays",
      definition: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      }
    },
    {
      name: "absentDays",
      definition: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      }
    },
    {
      name: "holidayDays",
      definition: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      }
    },
    {
      name: "dailyRate",
      definition: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0
      }
    },
    {
      name: "pagibigDeduction",
      definition: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0
      }
    },
    {
      name: "gsisDeduction",
      definition: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0
      }
    },
    {
      name: "autoGovernmentDeductions",
      definition: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      }
    },
    { name: "deductionOptions", definition: { type: DataTypes.TEXT, allowNull: true } },
    { name: "deductionBreakdown", definition: { type: DataTypes.TEXT, allowNull: true } },
    {
      name: "employerContribution",
      definition: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: 0 }
    },
    { name: "payFrequency", definition: { type: DataTypes.STRING, allowNull: false, defaultValue: "monthly" } },
    { name: "payslipStatus", definition: { type: DataTypes.STRING, allowNull: false, defaultValue: "draft" } },
    { name: "releasedAt", definition: { type: DataTypes.DATE, allowNull: true } },
    { name: "releasedBy", definition: { type: DataTypes.INTEGER, allowNull: true } },
    { name: "userId", definition: { type: DataTypes.INTEGER, allowNull: true } },
    { name: "batchId", definition: { type: DataTypes.STRING, allowNull: true } },
    { name: "remarks", definition: { type: DataTypes.TEXT, allowNull: true } },
    { name: "pera", definition: { type: DataTypes.DECIMAL(12, 2), allowNull: true, defaultValue: null } },
    { name: "deductionItems", definition: { type: DataTypes.TEXT, allowNull: true } },
    { name: "undeductedItems", definition: { type: DataTypes.TEXT, allowNull: true } }
  ];

  for (const column of missingColumns) {
    if (!columns[column.name]) {
      await queryInterface.addColumn(tableName, column.name, column.definition);
    }
  }
};

const ensureSalaryProfileColumns = async () => {
  const queryInterface = sequelize.getQueryInterface();
  const tableName = "SalaryProfiles";

  let columns;

  try {
    columns = await queryInterface.describeTable(tableName);
  } catch {
    return;
  }

  const missingColumns = [
    {
      name: "defaultPagibigDeduction",
      definition: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0
      }
    },
    {
      name: "defaultGsisDeduction",
      definition: {
        type: DataTypes.DECIMAL(12, 2),
        allowNull: false,
        defaultValue: 0
      }
    },
    {
      name: "autoGovernmentDeductions",
      definition: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      }
    },
    { name: "deductionOptions", definition: { type: DataTypes.TEXT, allowNull: true } }
  ];

  for (const column of missingColumns) {
    if (!columns[column.name]) {
      await queryInterface.addColumn(tableName, column.name, column.definition);
    }
  }
};

const ensureUserEmploymentColumns = async () => {
  const queryInterface = sequelize.getQueryInterface();
  const tableName = "Users";
  const columns = await queryInterface.describeTable(tableName);
  const employmentColumns = [
    ["contactNumber", { type: DataTypes.STRING, allowNull: true }],
    ["emergencyContact", { type: DataTypes.STRING, allowNull: true }],
    ["department", { type: DataTypes.STRING, allowNull: true }],
    ["position", { type: DataTypes.STRING, allowNull: true }],
    ["employeeCategory", { type: DataTypes.ENUM("regular", "cos", "job_order"), allowNull: true }],
    ["shiftSchedule", { type: DataTypes.STRING, allowNull: true }],
    ["flexiTime", { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }],
    ["officialTime", { type: DataTypes.TEXT, allowNull: true }],
    ["salaryGrade", { type: DataTypes.INTEGER, allowNull: true }],
    ["salaryStep", { type: DataTypes.INTEGER, allowNull: true }],
    ["salaryGradeUpdatedAt", { type: DataTypes.DATE, allowNull: true }],
    ["salaryGradeUpdatedBy", { type: DataTypes.INTEGER, allowNull: true }],
    ["passwordResetRequestedAt", { type: DataTypes.DATE, allowNull: true }]
  ];

  for (const [name, definition] of employmentColumns) {
    if (!columns[name]) {
      await queryInterface.addColumn(tableName, name, definition);
    }
  }
};

// Existing MySQL databases keep the old leave type ENUM after a safe sync;
// add "cto" (compensatory time-off) and "wellness" (CSC MC No. 01, s. 2026).
const ensureLeaveTypeEnum = async () => {
  const queryInterface = sequelize.getQueryInterface();
  const columns = await queryInterface.describeTable("LeaveRecords");
  const type = String(columns.leaveType?.type || "");
  if (/^ENUM/i.test(type) && (!/'cto'/i.test(type) || !/'wellness'/i.test(type))) {
    await queryInterface.changeColumn("LeaveRecords", "leaveType", {
      type: DataTypes.ENUM("annual", "sick", "emergency", "maternity", "paternity", "other", "cto", "wellness"),
      allowNull: false
    });
  }
};

// Service credits entered as a date range (CompensatoryCredits.endDate/days).
const ensureCompensatoryCreditColumns = async () => {
  const queryInterface = sequelize.getQueryInterface();
  const columns = await queryInterface.describeTable("CompensatoryCredits");
  if (!columns.endDate) await queryInterface.addColumn("CompensatoryCredits", "endDate", { type: DataTypes.DATEONLY, allowNull: true });
  if (!columns.days) await queryInterface.addColumn("CompensatoryCredits", "days", { type: DataTypes.DECIMAL(5, 2), allowNull: true });
};

const startServer = async () => {
  try {
    await sequelize.authenticate();

    const syncMode = String(process.env.DB_SYNC_MODE || "safe").toLowerCase();

    if (syncMode === "alter") {
      await sequelize.sync({ alter: true });
    } else if (syncMode === "force") {
      await sequelize.sync({ force: true });
    } else {
      await sequelize.sync();
    }

    await ensureSalaryRecordColumns();
    await ensureSalaryProfileColumns();
    await ensureUserEmploymentColumns();
    await ensureLeaveTypeEnum();
    await ensureCompensatoryCreditColumns();
    await ensureAttendanceEveningColumns();

    app.listen(PORT, () => {
      console.log("Server running on port", PORT);
    });
  } catch (err) {
    console.error("Database startup error:", err.message);
    process.exit(1);
  }
};

startServer();
