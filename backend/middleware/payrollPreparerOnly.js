// Batch payroll can be prepared and released by admin, HR and accounting.
export const PAYROLL_PREPARER_ROLES = ["admin", "hr", "accounting"];

export default function payrollPreparerOnly(req, res, next) {
  if (!req.user || !PAYROLL_PREPARER_ROLES.includes(String(req.user.role || "").toLowerCase())) {
    return res.status(403).json({ message: "Admin, HR or accounting access required." });
  }

  next();
}
