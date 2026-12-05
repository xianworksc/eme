import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Routes, Route } from "react-router-dom";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import ForgotPassword from "./pages/ForgotPassword";
import AdminDashboard from "./pages/AdminDashboard";
import StaffDashboard from "./pages/StaffDashboard";
import Settings from "./pages/Settings";
import AttendanceRecords from "./pages/AttendanceRecords";
import AdminForecasting from "./pages/AdminForecasting";
import LeaveManagement from "./pages/LeaveManagement";
import ProtectedRoute from "./components/ProtectedRoute";
import PageSkeleton from "./components/PageSkeleton";

// DataTables (+ export plugins) is only loaded when the Employees page is opened.
const EmployeeDirectory = lazy(() => import("./pages/EmployeeDirectory"));
const EmployeeImport = lazy(() => import("./pages/EmployeeImport"));
const AdminUsers = lazy(() => import("./pages/AdminUsers"));
const SalarySchedule = lazy(() => import("./pages/SalarySchedule"));
const OfficialTime = lazy(() => import("./pages/OfficialTime"));
const AccountingManagement = lazy(() => import("./pages/AccountingManagement"));
const BatchPayroll = lazy(() => import("./pages/BatchPayroll"));
const MyPayslips = lazy(() => import("./pages/MyPayslips"));
const LoanDeductions = lazy(() => import("./pages/LoanDeductions"));
const ServiceCredits = lazy(() => import("./pages/ServiceCredits"));
const MyLeaveCredits = lazy(() => import("./pages/MyLeaveCredits"));
const prefersDark = () => (localStorage.getItem("theme") || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";

export default function App() {

  return (

    <BrowserRouter>

      <Routes>

        <Route path="/" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route
          path="/admin/dashboard"
          element={(
            <ProtectedRoute allowedRoles={["admin"]}>
              <AdminDashboard />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/staff/dashboard"
          element={(
            <ProtectedRoute allowedRoles={["staff", "hr", "accounting"]}>
              <StaffDashboard />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/employees/accounts"
          element={(
            <ProtectedRoute allowedRoles={["admin", "hr"]}>
              <Suspense fallback={<PageSkeleton dark={prefersDark()} type="dashboard" />}>
                <AdminUsers />
              </Suspense>
            </ProtectedRoute>
          )}
        />
        {/* User Accounts moved under Employees → Accounts & Access. */}
        <Route path="/admin/users" element={<Navigate to="/employees/accounts" replace />} />
        <Route
          path="/employees/import"
          element={(
            <ProtectedRoute allowedRoles={["admin", "hr"]}>
              <Suspense fallback={<PageSkeleton dark={prefersDark()} type="dashboard" />}>
                <EmployeeImport />
              </Suspense>
            </ProtectedRoute>
          )}
        />
        <Route
          path="/employees"
          element={(
            <ProtectedRoute allowedRoles={["admin", "hr"]}>
              <Suspense fallback={<PageSkeleton dark={prefersDark()} type="dashboard" />}>
                <EmployeeDirectory />
              </Suspense>
            </ProtectedRoute>
          )}
        />
        <Route
          path="/salary-grades"
          element={(
            <ProtectedRoute allowedRoles={["admin", "hr", "accounting"]}>
              <Suspense fallback={<PageSkeleton dark={prefersDark()} type="dashboard" />}>
                <SalarySchedule />
              </Suspense>
            </ProtectedRoute>
          )}
        />
        <Route
          path="/official-time"
          element={(
            <ProtectedRoute allowedRoles={["admin", "hr"]}>
              <Suspense fallback={<PageSkeleton dark={prefersDark()} type="dashboard" />}>
                <OfficialTime />
              </Suspense>
            </ProtectedRoute>
          )}
        />
        <Route
          path="/admin/forecasting"
          element={(
            <ProtectedRoute allowedRoles={["admin"]}>
              <AdminForecasting />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/settings"
          element={(
            <ProtectedRoute allowedRoles={["admin", "staff", "hr", "accounting"]}>
              <Settings section="account" />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/settings/organization"
          element={(
            <ProtectedRoute allowedRoles={["admin"]}>
              <Settings section="organization" />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/settings/payslip"
          element={(
            <ProtectedRoute allowedRoles={["admin"]}>
              <Settings section="payslip" />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/settings/loan-types"
          element={(
            <ProtectedRoute allowedRoles={["admin"]}>
              <Settings section="loanTypes" />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/my-leave-credits"
          element={(
            <ProtectedRoute allowedRoles={["staff", "hr", "accounting"]}>
              <Suspense fallback={<PageSkeleton dark={prefersDark()} type="dashboard" />}>
                <MyLeaveCredits />
              </Suspense>
            </ProtectedRoute>
          )}
        />
        <Route
          path="/service-credits"
          element={(
            <ProtectedRoute allowedRoles={["admin", "hr"]}>
              <Suspense fallback={<PageSkeleton dark={prefersDark()} type="dashboard" />}>
                <ServiceCredits />
              </Suspense>
            </ProtectedRoute>
          )}
        />
        <Route
          path="/payroll/deductions"
          element={(
            <ProtectedRoute allowedRoles={["admin", "hr", "accounting"]}>
              <Suspense fallback={<PageSkeleton dark={prefersDark()} type="dashboard" />}>
                <LoanDeductions />
              </Suspense>
            </ProtectedRoute>
          )}
        />
        <Route
          path="/settings/service-credits"
          element={(
            <ProtectedRoute allowedRoles={["admin", "hr"]}>
              <Settings section="serviceCredits" />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/settings/theme"
          element={(
            <ProtectedRoute allowedRoles={["admin"]}>
              <Settings section="theme" />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/settings/deductions"
          element={(
            <ProtectedRoute allowedRoles={["admin", "hr", "accounting"]}>
              <Settings section="deductions" />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/attendance/records"
          element={(
            <ProtectedRoute allowedRoles={["admin", "hr"]}>
              <AttendanceRecords />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/leaves"
          element={(
            <ProtectedRoute allowedRoles={["admin", "hr"]}>
              <LeaveManagement />
            </ProtectedRoute>
          )}
        />
        <Route
          path="/payroll/batch"
          element={(
            <ProtectedRoute allowedRoles={["admin", "hr", "accounting"]}>
              <Suspense fallback={<PageSkeleton dark={prefersDark()} type="dashboard" />}>
                <BatchPayroll />
              </Suspense>
            </ProtectedRoute>
          )}
        />
        <Route
          path="/my-payslips"
          element={(
            <ProtectedRoute allowedRoles={["staff", "hr", "accounting"]}>
              <Suspense fallback={<PageSkeleton dark={prefersDark()} type="dashboard" />}>
                <MyPayslips />
              </Suspense>
            </ProtectedRoute>
          )}
        />
        <Route
          path="/accounting"
          element={(
            <ProtectedRoute allowedRoles={["admin", "accounting"]}>
              <Suspense fallback={<PageSkeleton dark={prefersDark()} type="dashboard" />}>
                <AccountingManagement />
              </Suspense>
            </ProtectedRoute>
          )}
        />

      </Routes>

    </BrowserRouter>

  );

}
