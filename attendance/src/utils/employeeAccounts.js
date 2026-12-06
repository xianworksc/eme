import { getAuthToken } from "./authSession";
import { DEPARTMENTS } from "./departments";

/**
 * Helpers shared by "Add employee", "Accounts & Access" and "Batch upload".
 * An employee and their login account are one record, so every helper here
 * works on both at once.
 */

export const CATEGORY_OPTIONS = [
  { value: "regular", label: "Regular (plantilla)" },
  { value: "cos", label: "Contract of Service (COS)" },
  { value: "job_order", label: "Job Order (JO)" }
];

export const ROLE_OPTIONS = [
  { value: "staff", label: "Staff", hint: "Own attendance, leave and payslips" },
  { value: "hr", label: "HR", hint: "Manages employees of their office" },
  { value: "accounting", label: "Accounting", hint: "Payroll and payslips" },
  { value: "admin", label: "Admin", hint: "Full access to every office" }
];

export const ROLE_LABELS = ROLE_OPTIONS.reduce((labels, role) => ({ ...labels, [role.value]: role.label }), {});

export const OFFICE_OPTIONS = DEPARTMENTS;

const request = async (API, path, { method = "GET", body } = {}) => {
  const token = getAuthToken();
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      Authorization: `Bearer ${token}`
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const error = new Error(data.message || data.error || "Request failed.");
    error.status = res.status;
    error.data = data;
    throw error;
  }

  return data;
};

export const fetchEmployeeFormOptions = (API) => request(API, "/api/admin/employees/options");
export const createEmployeeAccount = (API, payload) => request(API, "/api/admin/employees", { method: "POST", body: payload });
export const importEmployeeRows = (API, rows, { dryRun }) =>
  request(API, "/api/admin/employees/import", { method: "POST", body: { rows, dryRun } });
// Admin only. With `password` that password is set; without it a temporary
// password is generated and returned once.
export const resetEmployeePassword = (API, userId, password) =>
  request(API, `/api/admin/users/${userId}/reset-password`, { method: "PUT", ...(password ? { body: { password } } : {}) });
export const dismissPasswordRequest = (API, userId) =>
  request(API, `/api/admin/users/${userId}/dismiss-password-request`, { method: "PUT" });
// Same rule as the server (and Settings ▸ Account).
export const isStrongPassword = (value) => /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/.test(String(value || ""));
export const setEmployeeRole = (API, userId, role) =>
  request(API, `/api/admin/users/${userId}/role`, { method: "PUT", body: { role } });

// ---------------------------------------------------------------------------
// CSV / Excel
// ---------------------------------------------------------------------------

export const escapeCsvValue = (value) => {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, "\"\"")}"` : text;
};

export const downloadCsv = (rows, fileName) => {
  const csv = rows.map((row) => row.map(escapeCsvValue).join(",")).join("\r\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

export const TEMPLATE_HEADERS = [
  "Employee ID",
  "Full Name",
  "Email",
  "Office",
  "Category",
  "Position",
  "Contact Number",
  "Salary Grade",
  "Step",
  "Role"
];

export const downloadImportTemplate = ({ lockedOffice, emailDomain } = {}) => {
  const domain = emailDomain || "example.gov.ph";
  const office = OFFICE_OPTIONS.find((item) => item.value === lockedOffice)?.label;
  downloadCsv([
    TEMPLATE_HEADERS,
    ["1101", "Juan P. Dela Cruz", `juan.delacruz@${domain}`, office || "MPDO", "Regular", "Administrative Aide IV", "09171234567", "4", "1", "Staff"],
    ["1102", "Maria Lopez", "", office || "MSWDO", "COS", "Social Welfare Aide", "", "3", "", "Staff"],
    ["1103", "Pedro Ramos", `pedro.ramos@${domain}`, office || "GSO", "Job Order", "Utility Worker", "", "", "", ""]
  ], "employee-upload-template.csv");
};

/** Downloads the logins (with temporary passwords) created by an upload. */
export const downloadCreatedAccounts = (created, fileName = "new-employee-accounts.csv") => {
  downloadCsv([
    ["Employee ID", "Full Name", "Email (login)", "Temporary Password", "Office", "Category", "Role"],
    ...created.map((item) => [
      item.employeeBiometricId,
      item.CompleteName,
      item.email,
      item.temporaryPassword,
      officeLabel(item.office),
      categoryLabel(item.employeeCategory),
      ROLE_LABELS[item.role] || item.role
    ])
  ], fileName);
};

export const officeLabel = (value) =>
  OFFICE_OPTIONS.find((office) => office.value === String(value || "").toLowerCase())?.label || (value ? String(value).toUpperCase() : "");

export const categoryLabel = (value) =>
  ({ regular: "Regular", cos: "COS", job_order: "Job Order" })[value] || value || "";

const detectDelimiter = (line) => {
  const counts = [",", ";", "\t"].map((delimiter) => [delimiter, line.split(delimiter).length]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][0];
};

/** RFC 4180-ish CSV parser (quotes, escaped quotes, newlines in quotes). */
export const parseCsvText = (text) => {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const firstLine = source.split(/\r?\n/, 1)[0] || "";
  const delimiter = detectDelimiter(firstLine);
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];

    if (inQuotes) {
      if (char === "\"" && source[index + 1] === "\"") {
        field += "\"";
        index += 1;
      } else if (char === "\"") {
        inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === "\"") {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }

  return rows;
};

const columnIndex = (cellRef) => {
  const letters = String(cellRef || "").replace(/[0-9]/g, "");
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
};

/** Reads the first worksheet of an .xlsx file into rows of strings. */
export const parseXlsxFile = async (file) => {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const parser = new DOMParser();
  const readXml = async (path) => {
    const entry = zip.file(path);
    return entry ? parser.parseFromString(await entry.async("string"), "application/xml") : null;
  };

  const workbook = await readXml("xl/workbook.xml");
  const rels = await readXml("xl/_rels/workbook.xml.rels");
  const firstSheet = workbook?.getElementsByTagName("sheet")[0];
  const relId = firstSheet?.getAttribute("r:id") || firstSheet?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
  let sheetPath = "xl/worksheets/sheet1.xml";

  if (rels && relId) {
    const rel = [...rels.getElementsByTagName("Relationship")].find((item) => item.getAttribute("Id") === relId);
    const target = rel?.getAttribute("Target");
    if (target) sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
  }

  const sharedStringsXml = await readXml("xl/sharedStrings.xml");
  const sharedStrings = sharedStringsXml
    ? [...sharedStringsXml.getElementsByTagName("si")].map((si) =>
      [...si.getElementsByTagName("t")].map((t) => t.textContent).join(""))
    : [];

  const sheet = await readXml(sheetPath);
  if (!sheet) throw new Error("Could not read the first worksheet of this Excel file.");

  return [...sheet.getElementsByTagName("row")].map((rowNode) => {
    const values = [];
    [...rowNode.getElementsByTagName("c")].forEach((cell, position) => {
      const ref = cell.getAttribute("r");
      const index = ref ? columnIndex(ref) : position;
      const type = cell.getAttribute("t");
      const raw = cell.getElementsByTagName("v")[0]?.textContent ?? "";
      let value = raw;
      if (type === "s") value = sharedStrings[Number(raw)] ?? "";
      else if (type === "inlineStr") value = [...cell.getElementsByTagName("t")].map((t) => t.textContent).join("");
      else if (type === "b") value = raw === "1" ? "TRUE" : "FALSE";
      else if (raw && /^-?\d+\.0+$/.test(raw)) value = raw.replace(/\.0+$/, "");
      values[index] = value;
    });
    return Array.from(values, (value) => value ?? "");
  });
};

/**
 * Reads a CSV or Excel upload into `{ headers, rows }` where each row is an
 * object keyed by the file's own headers (the server matches the columns).
 */
export const readEmployeeFile = async (file) => {
  const name = String(file?.name || "").toLowerCase();
  let table;

  if (name.endsWith(".xlsx")) {
    table = await parseXlsxFile(file);
  } else if (name.endsWith(".xls")) {
    throw new Error("Old .xls files are not supported. In Excel choose File → Save As → CSV or Excel Workbook (.xlsx).");
  } else {
    table = parseCsvText(await file.text());
  }

  const nonEmpty = table.filter((row) => row.some((cell) => String(cell ?? "").trim() !== ""));
  if (nonEmpty.length < 2) {
    throw new Error("The file needs a header row and at least one employee row.");
  }

  const headerRowIndex = table.indexOf(nonEmpty[0]);
  const headers = nonEmpty[0].map((header) => String(header ?? "").trim());
  const rows = [];

  table.slice(headerRowIndex + 1).forEach((cells, offset) => {
    if (!cells.some((cell) => String(cell ?? "").trim() !== "")) return;
    const row = { __rowNumber: headerRowIndex + offset + 2 };
    headers.forEach((header, index) => {
      if (header) row[header] = String(cells[index] ?? "").trim();
    });
    rows.push(row);
  });

  return { headers, rows };
};

export const copyToClipboard = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
};
