import test from "node:test";
import assert from "node:assert/strict";
import {
  buildUserAttributes,
  generateTemporaryPassword,
  mapImportRow,
  normalizeCategory,
  normalizeOffice,
  planEmployeeImport,
  suggestEmail,
  validateEmployeeInput
} from "../utils/employeeOnboarding.js";

const STRONG_PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,}$/;
const admin = { id: 1, role: "admin", campus: "mayor's office", email: "admin@bongabong.gov.ph" };
const hr = { id: 2, role: "hr", campus: "hrmo", email: "hr@bongabong.gov.ph" };

const baseInput = {
  name: "Juan Dela Cruz",
  email: "Juan@Bongabong.gov.ph",
  biometricId: "3001",
  office: "MPDO",
  category: "Regular"
};

test("temporary passwords always satisfy the strong password rule", () => {
  for (let index = 0; index < 500; index += 1) {
    const password = generateTemporaryPassword();
    assert.equal(password.length, 12);
    assert.match(password, STRONG_PASSWORD_REGEX);
  }
});

test("offices and categories accept common spellings", () => {
  assert.equal(normalizeOffice("Mayor's Office"), "mayor's office");
  assert.equal(normalizeOffice("mayors office"), "mayor's office");
  assert.equal(normalizeOffice("HRMO"), "hrmo");
  assert.equal(normalizeOffice("Vice Mayor's Office"), "vice mayor office");
  assert.equal(normalizeOffice("ccs"), null);
  assert.equal(normalizeCategory("Job Order"), "job_order");
  assert.equal(normalizeCategory("JO"), "job_order");
  assert.equal(normalizeCategory("Contract of Service"), "cos");
  assert.equal(normalizeCategory("permanent"), "regular");
});

test("admin can create any role; values are normalised", () => {
  const { value, errors } = validateEmployeeInput({ ...baseInput, role: "Accounting", salaryGrade: "SG-11", salaryStep: "3" }, admin);
  assert.deepEqual(errors, []);
  assert.equal(value.email, "juan@bongabong.gov.ph");
  assert.equal(value.office, "mpdo");
  assert.equal(value.employeeCategory, "regular");
  assert.equal(value.role, "accounting");
  assert.equal(value.salaryGrade, 11);
  assert.equal(value.salaryStep, 3);
});

test("required fields are reported together", () => {
  const { value, errors } = validateEmployeeInput({}, admin);
  assert.equal(value, null);
  assert.equal(errors.length, 5);
});

test("HR defaults to and is limited to their own office and Staff role", () => {
  const own = validateEmployeeInput({ ...baseInput, office: "" }, hr);
  assert.equal(own.value.office, "hrmo");
  assert.equal(own.value.role, "staff");

  const otherOffice = validateEmployeeInput(baseInput, hr);
  assert.equal(otherOffice.value, null);
  assert.match(otherOffice.errors.join(" "), /own office/);

  const elevated = validateEmployeeInput({ ...baseInput, office: "hrmo", role: "admin" }, hr);
  assert.equal(elevated.value, null);
  assert.match(elevated.errors.join(" "), /Staff accounts/);
});

test("job order employees never get a salary grade", () => {
  const { value, warnings } = validateEmployeeInput({ ...baseInput, category: "job order", salaryGrade: "4" }, admin);
  assert.equal(value.salaryGrade, null);
  assert.equal(warnings.length, 1);
});

test("invalid salary step is rejected", () => {
  const { value, errors } = validateEmployeeInput({ ...baseInput, salaryGrade: "33", salaryStep: "5" }, admin);
  assert.equal(value, null);
  assert.match(errors[0], /between 1 and 2/);
});

test("upload headers are matched by common aliases and split names are joined", () => {
  const mapped = mapImportRow({
    "EMP NO": "4001",
    "First Name": "Ana",
    "Middle Name": "B",
    "Last Name": "Reyes",
    "E-mail Address": "ana@x.gov.ph",
    Department: "Budget",
    "Employment Type": "COS",
    SG: "6"
  });
  assert.equal(mapped.biometricId, "4001");
  assert.equal(mapped.name, "Ana B. Reyes");
  assert.equal(mapped.email, "ana@x.gov.ph");
  assert.equal(mapped.office, "Budget");
  assert.equal(mapped.category, "COS");
  assert.equal(mapped.salaryGrade, "6");
});

test("suggested emails drop middle initials and accents", () => {
  assert.equal(suggestEmail("José P. Rizal", "lgu.gov.ph"), "jose.rizal@lgu.gov.ph");
  assert.equal(suggestEmail("Cher", "lgu.gov.ph"), "cher@lgu.gov.ph");
});

test("import plan skips existing employees and repeats, and reports errors", () => {
  const rows = [
    { "Employee ID": "1001", Name: "Existing Person", Email: "new@lgu.gov.ph", Office: "mpdo", Category: "regular" },
    { "Employee ID": "5001", Name: "Taken Email", Email: "hr@lgu.gov.ph", Office: "mpdo", Category: "regular" },
    { "Employee ID": "5002", Name: "Fresh One", Email: "fresh@lgu.gov.ph", Office: "mpdo", Category: "cos" },
    { "Employee ID": "5002", Name: "Fresh Again", Email: "fresh2@lgu.gov.ph", Office: "mpdo", Category: "cos" },
    { "Employee ID": "5003", Name: "No Office", Email: "x@lgu.gov.ph", Category: "jo" },
    { "Employee ID": "5004", Name: "MARIA CLARA", Office: "gso", Category: "jo" }
  ];
  const plan = planEmployeeImport(rows, {
    requester: admin,
    emailDomain: "lgu.gov.ph",
    existing: { emails: new Set(["hr@lgu.gov.ph", "maria.clara@lgu.gov.ph"]), biometricIds: new Set(["1001"]) }
  });

  assert.deepEqual(plan.rows.map((row) => row.status), ["skipped", "skipped", "ready", "skipped", "error", "ready"]);
  assert.deepEqual(plan.summary, { total: 6, ready: 2, skipped: 3, errors: 1 });
  assert.match(plan.rows[0].reason, /1001 already exists/);
  assert.match(plan.rows[1].reason, /already has an account/);
  assert.match(plan.rows[3].reason, /Duplicate of row 4/);
  // Shouted names are tidied and a free generated email is chosen.
  assert.equal(plan.rows[5].name, "Maria Clara");
  assert.equal(plan.rows[5].email, "maria.clara2@lgu.gov.ph");
});

test("user attributes create a verified login that is also the employee record", () => {
  const { value } = validateEmployeeInput({ ...baseInput, salaryGrade: "9" }, admin);
  const now = new Date("2026-12-03T00:00:00Z");
  const attributes = buildUserAttributes(value, { passwordHash: "hash", createdBy: 1, now });
  assert.equal(attributes.verified, true);
  assert.equal(attributes.campus, "mpdo");
  assert.equal(attributes.college, "mpdo");
  assert.equal(attributes.password, "hash");
  assert.equal(attributes.salaryStep, 1);
  assert.equal(attributes.salaryGradeUpdatedBy, 1);
  assert.equal(attributes.salaryGradeUpdatedAt, now);
});
