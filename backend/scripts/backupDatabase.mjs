import dotenv from "dotenv";
import mysql from "mysql2/promise";
import { escape } from "mysql2";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const backendDirectory = path.resolve(scriptDirectory, "..");
dotenv.config({ path: path.join(backendDirectory, ".env") });

const connection = await mysql.createConnection({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  database: process.env.DB_NAME
});

try {
  await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
  await connection.beginTransaction();

  const [tables] = await connection.query("SHOW TABLES");
  const lines = [
    `-- ${process.env.DB_NAME} database backup created before payroll schema changes`,
    "SET NAMES utf8mb4;",
    "SET FOREIGN_KEY_CHECKS=0;"
  ];

  for (const tableRow of tables) {
    const tableName = String(Object.values(tableRow)[0]);
    const quotedTable = `\`${tableName.replace(/`/g, "``")}\``;
    const [createRows] = await connection.query(`SHOW CREATE TABLE ${quotedTable}`);
    const createSql = Object.values(createRows[0])[1];
    const [rows] = await connection.query(`SELECT * FROM ${quotedTable}`);

    lines.push(`DROP TABLE IF EXISTS ${quotedTable};`, `${createSql};`);

    if (rows.length > 0) {
      const columns = Object.keys(rows[0]);
      const quotedColumns = columns.map((column) => `\`${column.replace(/`/g, "``")}\``).join(", ");
      const values = rows.map((row) => `(${columns.map((column) => escape(row[column])).join(", ")})`).join(",\n");
      lines.push(`INSERT INTO ${quotedTable} (${quotedColumns}) VALUES\n${values};`);
    }
  }

  await connection.commit();
  lines.push("SET FOREIGN_KEY_CHECKS=1;");

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDirectory = path.join(backendDirectory, "backups");
  const backupPath = path.join(backupDirectory, `payroll-before-leave-schema-${timestamp}.sql`);
  await fs.mkdir(backupDirectory, { recursive: true });
  await fs.writeFile(backupPath, `${lines.join("\n\n")}\n`, "utf8");
  console.log(`Created database backup: ${backupPath}`);
} catch (error) {
  await connection.rollback().catch(() => {});
  throw error;
} finally {
  await connection.end();
}
