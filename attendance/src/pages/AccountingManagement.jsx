import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { SOURCE_LABELS, describeOfficialTime, formatDuration } from "../utils/officialTime";
import {
  Wallet,
  LayoutDashboard,
  FileSpreadsheet,
  Users,
  BarChart3,
  LogOut,
  Menu,
  X,
  Loader,
  Save,
  Trash2,
  PlusCircle,
  AlertTriangle
} from "lucide-react";
import PageSkeleton from "../components/PageSkeleton";
import SidebarBranding from "../components/SidebarBranding";
import { getSidebarNavigation } from "../components/sidebarNavigation";
import { clearAuthSession, getAuthToken, getAuthUserFromToken } from "../utils/authSession";
import { getNetworkBasedSkeletonDelay } from "../utils/networkSkeleton";
import { GovernmentDeductionBreakdown, GovernmentDeductionSettings } from "../components/GovernmentDeductions";

const OFFICE_OPTIONS = [
  { value: "tourism", label: "Tourism" },
  { value: "mayor's office", label: "Mayor's Office" },
  { value: "hrmo", label: "HRMO" },
  { value: "sb", label: "SB" },
  { value: "vice mayor office", label: "Vice Mayor Office" },
  { value: "mpdo", label: "MPDO" },
  { value: "mswdo", label: "MSWDO" },
  { value: "meo", label: "MEO" },
  { value: "mao", label: "MAO" },
  { value: "budget", label: "Budget" },
  { value: "malasakit", label: "Malasakit" },
  { value: "gad", label: "GAD" },
  { value: "bac", label: "BAC" },
  { value: "treasurer", label: "Treasurer" },
  { value: "accounting", label: "Accounting" },
  { value: "masso", label: "MASSO" },
  { value: "gso", label: "GSO" },
  { value: "mcr", label: "MCR" }
];
const DEFAULT_OFFICE = OFFICE_OPTIONS[0].value;
const EMPLOYEE_CATEGORY_OPTIONS = ["regular", "cos", "job_order"];

const formatOfficeLabel = (value) => {
  const normalized = String(value || "").trim().toLowerCase();

  if (normalized === "mayor's office" || normalized === "mayors office") {
    return "Mayor's Office";
  }

  if (normalized === "hrmo") {
    return "HRMO";
  }

  return value || "";
};

const formatMoney = (value) => {
  const amount = Number(value || 0);
  return Number.isFinite(amount) ? amount.toLocaleString("en-PH", { style: "currency", currency: "PHP" }) : "₱0.00";
};

export default function AccountingManagement() {
  const navigate = useNavigate();
  const location = useLocation();
  const API = import.meta.env.VITE_API_URL;
  const token = getAuthToken();
  const authUser = getAuthUserFromToken();
  const role = authUser?.role || "staff";

  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem("theme");

    if (savedTheme) {
      return savedTheme === "dark";
    }

    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [pageLoading, setPageLoading] = useState(true);
  const [loadingData, setLoadingData] = useState(true);
  const [salaryProfiles, setSalaryProfiles] = useState([]);
  const [employeeOptions, setEmployeeOptions] = useState([]);
  const [profileLoading, setProfileLoading] = useState(false);
  const [autofillingSalary, setAutofillingSalary] = useState(false);
  const [salarySaving, setSalarySaving] = useState(false);
  const [salaryDeletingId, setSalaryDeletingId] = useState(null);
  const [pendingSalaryDelete, setPendingSalaryDelete] = useState(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileDeletingId, setProfileDeletingId] = useState(null);

  const [salaryRecords, setSalaryRecords] = useState([]);
  const [salaryPreview, setSalaryPreview] = useState(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const now = new Date();
  const [month, setMonth] = useState(String(now.getMonth() + 1));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [typeFilter, setTypeFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [officeFilter, setOfficeFilter] = useState("all");

  const [editingSalary, setEditingSalary] = useState(null);
  const [selectedProfileBiometricId, setSelectedProfileBiometricId] = useState("");
  const [salaryEmployeeName, setSalaryEmployeeName] = useState("");
  const [salaryEmployeeBiometricId, setSalaryEmployeeBiometricId] = useState("");
  const [salaryCategory, setSalaryCategory] = useState("regular");
  const [salaryGrade, setSalaryGrade] = useState("");
  const [salaryGradeAmount, setSalaryGradeAmount] = useState("");
  const [salaryWorkingDays, setSalaryWorkingDays] = useState("22");
  const [salaryPresentDays, setSalaryPresentDays] = useState("22");
  const [salaryAbsentDays, setSalaryAbsentDays] = useState("");
  const [salaryHolidayDays, setSalaryHolidayDays] = useState("");
  const [salaryDailyRate, setSalaryDailyRate] = useState("");
  const [salaryPayPeriodStart, setSalaryPayPeriodStart] = useState(() => now.toISOString().slice(0, 10));
  const [salaryPayPeriodEnd, setSalaryPayPeriodEnd] = useState(() => now.toISOString().slice(0, 10));
  const [salaryAllowance, setSalaryAllowance] = useState("");
  const [salaryOvertimeHours, setSalaryOvertimeHours] = useState("");
  const [salaryOvertimeRate, setSalaryOvertimeRate] = useState("");
  const [salaryTax, setSalaryTax] = useState("");
  const [salarySss, setSalarySss] = useState("");
  const [salaryGsis, setSalaryGsis] = useState("");
  const [salaryPhilhealth, setSalaryPhilhealth] = useState("");
  const [salaryPagibig, setSalaryPagibig] = useState("");
  const [salaryOtherDeduction, setSalaryOtherDeduction] = useState("");
  const [salaryAutoGovernmentDeductions, setSalaryAutoGovernmentDeductions] = useState(true);
  const [salaryDeductionOptions, setSalaryDeductionOptions] = useState({});
  const [deductionConfig, setDeductionConfig] = useState(null);
  const [salaryStatus, setSalaryStatus] = useState("pending");
  const [salaryOffice, setSalaryOffice] = useState(DEFAULT_OFFICE);

  const [editingProfile, setEditingProfile] = useState(null);
  const [profileEmployeeBiometricId, setProfileEmployeeBiometricId] = useState("");
  const [profileEmployeeName, setProfileEmployeeName] = useState("");
  const [profileCategory, setProfileCategory] = useState("regular");
  const [profileSalaryGrade, setProfileSalaryGrade] = useState("");
  const [profileSalaryGradeAmount, setProfileSalaryGradeAmount] = useState("");
  const [profileDailyRate, setProfileDailyRate] = useState("");
  const [profileAllowance, setProfileAllowance] = useState("");
  const [profileTax, setProfileTax] = useState("");
  const [profileSss, setProfileSss] = useState("");
  const [profileGsis, setProfileGsis] = useState("");
  const [profilePhilhealth, setProfilePhilhealth] = useState("");
  const [profilePagibig, setProfilePagibig] = useState("");
  const [profileOtherDeduction, setProfileOtherDeduction] = useState("");
  const [profileAutoGovernmentDeductions, setProfileAutoGovernmentDeductions] = useState(true);
  const [profileDeductionOptions, setProfileDeductionOptions] = useState({});
  const [profileOffice, setProfileOffice] = useState(DEFAULT_OFFICE);

  const profileEmployeeOptions = employeeOptions.filter((employee) => (
    editingProfile
      ? employee.employeeBiometricId === editingProfile.employeeBiometricId
      : !salaryProfiles.some((profile) => profile.employeeBiometricId === employee.employeeBiometricId)
  ));

  // Salary Grade + Step assigned by HR/admin (Employees page). When present,
  // the backend prices regular/COS pay from the salary schedule, so the grade
  // and amount fields become read-only here.
  const assignedSalaryByBiometric = useMemo(
    () => new Map(employeeOptions.filter((employee) => employee.assignedSalary).map((employee) => [String(employee.employeeBiometricId), employee.assignedSalary])),
    [employeeOptions]
  );
  const salaryAssigned = !editingSalary && salaryCategory !== "job_order"
    ? assignedSalaryByBiometric.get(salaryEmployeeBiometricId.trim()) || null
    : null;
  const profileAssigned = profileCategory !== "job_order"
    ? assignedSalaryByBiometric.get(profileEmployeeBiometricId.trim()) || null
    : null;

  const navItems = getSidebarNavigation(role);

  const resetProfileForm = () => {
    setEditingProfile(null);
    setProfileEmployeeBiometricId("");
    setProfileEmployeeName("");
    setProfileCategory("regular");
    setProfileSalaryGrade("");
    setProfileSalaryGradeAmount("");
    setProfileDailyRate("");
    setProfileAllowance("");
    setProfileTax("");
    setProfileSss("");
    setProfileGsis("");
    setProfilePhilhealth("");
    setProfilePagibig("");
    setProfileOtherDeduction("");
    setProfileAutoGovernmentDeductions(true);
    setProfileDeductionOptions({});
    setProfileOffice(DEFAULT_OFFICE);
  };

  const applyEditingProfile = (profile) => {
    setEditingProfile(profile);
    setProfileEmployeeBiometricId(profile.employeeBiometricId || "");
    setProfileEmployeeName(profile.employeeName || "");
    setProfileCategory(profile.employeeCategory || "regular");
    setProfileSalaryGrade(profile.salaryGrade || "");
    setProfileSalaryGradeAmount(String(profile.salaryGradeAmount || "0"));
    setProfileDailyRate(String(profile.dailyRate || "0"));
    setProfileAllowance(String(profile.defaultAllowance || "0"));
    setProfileTax(String(profile.defaultTaxDeduction || "0"));
    setProfileSss(String(profile.defaultSssDeduction || "0"));
    setProfileGsis(String(profile.defaultGsisDeduction || "0"));
    setProfilePhilhealth(String(profile.defaultPhilhealthDeduction || "0"));
    setProfilePagibig(String(profile.defaultPagibigDeduction || "0"));
    setProfileOtherDeduction(String(profile.defaultOtherDeduction || "0"));
    setProfileAutoGovernmentDeductions(profile.autoGovernmentDeductions !== false);
    setProfileDeductionOptions(profile.deductionOptions || {});
    setProfileOffice(profile.campus || DEFAULT_OFFICE);
  };

  const selectProfileEmployee = (biometricId) => {
    setProfileEmployeeBiometricId(biometricId);
    const employee = employeeOptions.find((item) => item.employeeBiometricId === biometricId);
    if (!employee) {
      setProfileEmployeeName("");
      return;
    }
    setProfileEmployeeName(employee.employeeName || "");
    if (EMPLOYEE_CATEGORY_OPTIONS.includes(employee.employeeCategory)) {
      setProfileCategory(employee.employeeCategory);
    }
    const office = String(employee.campus || "").trim().toLowerCase();
    if (OFFICE_OPTIONS.some((item) => item.value === office)) setProfileOffice(office);
  };

  const resetSalaryForm = () => {
    setEditingSalary(null);
    setSelectedProfileBiometricId("");
    setSalaryEmployeeName("");
    setSalaryEmployeeBiometricId("");
    setSalaryCategory("regular");
    setSalaryGrade("");
    setSalaryGradeAmount("");
    setSalaryWorkingDays("22");
    setSalaryPresentDays("22");
    setSalaryAbsentDays("");
    setSalaryHolidayDays("");
    setSalaryDailyRate("");
    setSalaryPayPeriodStart(now.toISOString().slice(0, 10));
    setSalaryPayPeriodEnd(now.toISOString().slice(0, 10));
    setSalaryAllowance("");
    setSalaryOvertimeHours("");
    setSalaryOvertimeRate("");
    setSalaryTax("");
    setSalarySss("");
    setSalaryGsis("");
    setSalaryPhilhealth("");
    setSalaryPagibig("");
    setSalaryOtherDeduction("");
    setSalaryAutoGovernmentDeductions(true);
    setSalaryDeductionOptions({});
    setSalaryStatus("pending");
    setSalaryOffice(DEFAULT_OFFICE);
    setSalaryPreview(null);
  };

  const applyEditingSalary = (record) => {
    setEditingSalary(record);
    setSalaryEmployeeName(record.employeeName || "");
    setSalaryEmployeeBiometricId(record.employeeBiometricId || "");
    setSalaryCategory(record.employeeCategory || "regular");
    setSalaryGrade(record.salaryGrade || "");
    setSalaryGradeAmount(String(record.salaryGradeAmount || "0"));
    setSalaryWorkingDays(String(record.workingDays || "0"));
    setSalaryPresentDays(String(record.presentDays || "0"));
    setSalaryAbsentDays(String(record.absentDays || "0"));
    setSalaryHolidayDays(String(record.holidayDays || "0"));
    setSalaryDailyRate(String(record.dailyRate || "0"));
    setSalaryPayPeriodStart(String(record.payPeriodStart || "").slice(0, 10));
    setSalaryPayPeriodEnd(String(record.payPeriodEnd || "").slice(0, 10));
    setSalaryAllowance(String(record.allowance || "0"));
    setSalaryOvertimeHours(String(record.overtimeHours || "0"));
    setSalaryOvertimeRate(String(record.overtimeRate || "0"));
    setSalaryTax(String(record.taxDeduction || "0"));
    setSalarySss(String(record.sssDeduction || "0"));
    setSalaryGsis(String(record.gsisDeduction || "0"));
    setSalaryPhilhealth(String(record.philhealthDeduction || "0"));
    setSalaryPagibig(String(record.pagibigDeduction || "0"));
    setSalaryOtherDeduction(String(record.otherDeduction || "0"));
    setSalaryAutoGovernmentDeductions(record.autoGovernmentDeductions !== false);
    setSalaryDeductionOptions(record.deductionOptions || {});
    setSalaryStatus(String(record.status || "pending"));
    setSalaryOffice(String(record.campus || DEFAULT_OFFICE).toLowerCase());
    setSalaryPreview({
      basicSalary: Number(record.basicSalary || 0),
      allowance: Number(record.allowance || 0),
      overtimeHours: Number(record.overtimeHours || 0),
      overtimeRate: Number(record.overtimeRate || 0),
      overtimePay: Number(record.overtimePay || 0),
      taxDeduction: Number(record.taxDeduction || 0),
      sssDeduction: Number(record.sssDeduction || 0),
      gsisDeduction: Number(record.gsisDeduction || 0),
      philhealthDeduction: Number(record.philhealthDeduction || 0),
      pagibigDeduction: Number(record.pagibigDeduction || 0),
      otherDeduction: Number(record.otherDeduction || 0),
      autoGovernmentDeductions: record.autoGovernmentDeductions !== false,
      deductionBreakdown: record.deductionBreakdown || null,
      employerContribution: Number(record.employerContribution || 0),
      grossSalary: Number(record.grossSalary || 0),
      totalDeduction: Number(record.totalDeduction || 0),
      netSalary: Number(record.netSalary || 0)
    });
  };

  const buildOfficeParam = () => (officeFilter !== "all" ? officeFilter : "");

  const fetchData = async () => {
    if (!token) {
      navigate("/");
      return;
    }

    setLoadingData(true);
    setError("");

    try {
      const summaryParams = new URLSearchParams({ month: String(month), year: String(year) });
      const office = buildOfficeParam();

      if (office) {
        summaryParams.set("department", office);
      }

      const [salariesRes, profilesRes] = await Promise.all([
        fetch(`${API}/api/accounting/salaries?${summaryParams.toString()}${search.trim() ? `&search=${encodeURIComponent(search.trim())}` : ""}`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        }),
        fetch(`${API}/api/accounting/salary-profiles${office ? `?department=${encodeURIComponent(office)}` : ""}`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        })
      ]);

      const salariesData = await salariesRes.json();
      const profilesData = await profilesRes.json();

      if (!salariesRes.ok) {
        setError(salariesData.message || salariesData.error || "Failed to load salary records.");
        return;
      }

      if (!profilesRes.ok) {
        setError(profilesData.message || profilesData.error || "Failed to load salary profiles.");
        return;
      }

      setSalaryRecords(salariesData.records || []);
      setSalaryProfiles(profilesData.profiles || []);
      setEmployeeOptions(profilesData.employees || []);
    } catch {
      setError("Connection error while loading accounting data.");
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    localStorage.setItem("theme", isDarkMode ? "dark" : "light");
  }, [isDarkMode]);

  useEffect(() => {
    const delay = getNetworkBasedSkeletonDelay();
    const timer = setTimeout(() => setPageLoading(false), delay);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    fetchData();
  }, [API, token, month, year, search, officeFilter]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    fetch(`${API}/api/deduction-settings`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (active && data?.settings) setDeductionConfig(data.settings); })
      .catch(() => {});
    return () => { active = false; };
  }, [API, token]);

  useEffect(() => {
    if (!salaryPreview || !salaryEmployeeBiometricId.trim() || !salaryPayPeriodStart || !salaryPayPeriodEnd) return undefined;
    let active = true;
    let refreshing = false;
    const refreshPayrollPreview = async () => {
      if (refreshing || document.visibilityState === "hidden") return;
      refreshing = true;
      try {
        const res = await fetch(`${API}/api/accounting/salaries/compute`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify(buildSalaryPayload())
        });
        const data = await res.json();
        if (active && res.ok && data.computation) {
          setSalaryPreview({ ...data.computation, ...(data.leavePayroll || {}) });
        }
      } catch {
        // Keep the last valid preview if the connection is temporarily unavailable.
      } finally {
        refreshing = false;
      }
    };
    const timer = window.setInterval(refreshPayrollPreview, 10000);
    window.addEventListener("focus", refreshPayrollPreview);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshPayrollPreview);
    };
  }, [API, token, Boolean(salaryPreview), salaryEmployeeBiometricId, salaryPayPeriodStart, salaryPayPeriodEnd,
    salaryCategory, salaryGradeAmount, salaryDailyRate, salaryWorkingDays, salaryPresentDays, salaryAbsentDays,
    salaryHolidayDays, salaryAllowance, salaryOvertimeHours, salaryOvertimeRate, salaryTax, salarySss, salaryGsis,
    salaryPhilhealth, salaryPagibig, salaryOtherDeduction, salaryAutoGovernmentDeductions, salaryDeductionOptions]);

  const handleLogout = () => {
    clearAuthSession();
    navigate("/");
  };

  const handleAutofillSalary = async () => {
    const biometricId = (selectedProfileBiometricId || salaryEmployeeBiometricId).trim();

    if (!biometricId) {
      setError("Select a salary profile or enter biometric ID first.");
      return;
    }

    if (!salaryPayPeriodStart || !salaryPayPeriodEnd) {
      setError("Pay period dates are required before autofill.");
      return;
    }

    setAutofillingSalary(true);
    setError("");

    try {
      const res = await fetch(`${API}/api/accounting/salaries/autofill`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          employeeBiometricId: biometricId,
          payPeriodStart: salaryPayPeriodStart,
          payPeriodEnd: salaryPayPeriodEnd
        })
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.message || data.error || "Failed to auto-fill salary data.");
        return;
      }

      const suggested = data.suggested || {};
      setSalaryEmployeeName(suggested.employeeName || "");
      setSalaryEmployeeBiometricId(suggested.employeeBiometricId || biometricId);
      setSalaryCategory(suggested.employeeCategory || "regular");
      setSalaryGrade(suggested.salaryGrade || "");
      setSalaryGradeAmount(String(suggested.salaryGradeAmount || "0"));
      setSalaryDailyRate(String(suggested.dailyRate || "0"));
      setSalaryWorkingDays(String(suggested.workingDays || "0"));
      setSalaryPresentDays(String(suggested.presentDays || "0"));
      setSalaryAbsentDays(String(suggested.absentDays || "0"));
      setSalaryHolidayDays(String(suggested.holidayDays || "0"));
      setSalaryAllowance(String(suggested.allowance || "0"));
      setSalaryTax(String(suggested.taxDeduction || "0"));
      setSalarySss(String(suggested.sssDeduction || "0"));
      setSalaryGsis(String(suggested.gsisDeduction || "0"));
      setSalaryPhilhealth(String(suggested.philhealthDeduction || "0"));
      setSalaryPagibig(String(suggested.pagibigDeduction || "0"));
      setSalaryOtherDeduction(String(suggested.otherDeduction || "0"));
      setSalaryAutoGovernmentDeductions(suggested.autoGovernmentDeductions !== false);
      setSalaryDeductionOptions(suggested.deductionOptions || {});
      setSalaryOffice(String(suggested.campus || salaryOffice));
      setSalaryPreview(data.computation ? { ...data.computation, ...(data.leavePayroll || {}) } : null);
      setSuccess("Salary fields auto-filled from profile and attendance records.");
    } catch {
      setError("Connection error while auto-filling salary.");
    } finally {
      setAutofillingSalary(false);
    }
  };

  const handleSaveProfile = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");

    if (!profileEmployeeBiometricId.trim()) {
      setError("Profile biometric ID is required.");
      return;
    }

    if (!profileEmployeeName.trim()) {
      setError("Profile employee name is required.");
      return;
    }

    setProfileSaving(true);

    try {
      const payload = {
        employeeBiometricId: profileEmployeeBiometricId.trim(),
        employeeName: profileEmployeeName.trim(),
        employeeCategory: profileCategory,
        salaryGrade: profileAssigned ? profileAssigned.label : profileSalaryGrade,
        salaryGradeAmount: profileAssigned ? profileAssigned.monthlySalary : Number(profileSalaryGradeAmount || 0),
        dailyRate: Number(profileDailyRate || 0),
        defaultAllowance: Number(profileAllowance || 0),
        defaultTaxDeduction: Number(profileTax || 0),
        defaultSssDeduction: Number(profileSss || 0),
        defaultGsisDeduction: Number(profileGsis || 0),
        defaultPhilhealthDeduction: Number(profilePhilhealth || 0),
        defaultPagibigDeduction: Number(profilePagibig || 0),
        defaultOtherDeduction: Number(profileOtherDeduction || 0),
        autoGovernmentDeductions: profileAutoGovernmentDeductions,
        deductionOptions: profileDeductionOptions,
        campus: profileOffice
      };

      const endpoint = editingProfile
        ? `${API}/api/accounting/salary-profiles/${editingProfile.id}`
        : `${API}/api/accounting/salary-profiles`;

      const res = await fetch(endpoint, {
        method: editingProfile ? "PUT" : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.message || data.error || "Failed to save salary profile.");
        return;
      }

      setSuccess(editingProfile ? "Salary profile updated." : "Salary profile created.");
      resetProfileForm();
      await fetchData();
    } catch {
      setError("Connection error while saving salary profile.");
    } finally {
      setProfileSaving(false);
    }
  };

  const handleDeleteProfile = async (profile) => {
    const confirmed = window.confirm(`Delete salary profile for ${profile.employeeName}?`);

    if (!confirmed) {
      return;
    }

    setProfileDeletingId(profile.id);
    setError("");
    setSuccess("");

    try {
      const res = await fetch(`${API}/api/accounting/salary-profiles/${profile.id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.message || data.error || "Failed to delete salary profile.");
        return;
      }

      setSuccess("Salary profile deleted.");

      if (editingProfile?.id === profile.id) {
        resetProfileForm();
      }

      await fetchData();
    } catch {
      setError("Connection error while deleting salary profile.");
    } finally {
      setProfileDeletingId(null);
    }
  };

  const buildSalaryPayload = () => {
    const campusValue = salaryOffice;

    return {
      employeeName: salaryEmployeeName.trim(),
      employeeBiometricId: salaryEmployeeBiometricId.trim(),
      employeeCategory: salaryCategory,
      salaryGrade: salaryAssigned ? salaryAssigned.label : salaryGrade.trim(),
      salaryGradeAmount: salaryAssigned ? salaryAssigned.monthlySalary : Number(salaryGradeAmount || 0),
      workingDays: Number(salaryWorkingDays || 0),
      presentDays: Number(salaryPresentDays || 0),
      absentDays: Number(salaryAbsentDays || 0),
      holidayDays: Number(salaryHolidayDays || 0),
      dailyRate: Number(salaryDailyRate || 0),
      payPeriodStart: salaryPayPeriodStart,
      payPeriodEnd: salaryPayPeriodEnd,
      allowance: Number(salaryAllowance || 0),
      overtimeHours: Number(salaryOvertimeHours || 0),
      overtimeRate: Number(salaryOvertimeRate || 0),
      taxDeduction: Number(salaryTax || 0),
      sssDeduction: Number(salarySss || 0),
      gsisDeduction: Number(salaryGsis || 0),
      philhealthDeduction: Number(salaryPhilhealth || 0),
      pagibigDeduction: Number(salaryPagibig || 0),
      otherDeduction: Number(salaryOtherDeduction || 0),
      autoGovernmentDeductions: salaryAutoGovernmentDeductions,
      deductionOptions: salaryDeductionOptions,
      status: salaryStatus,
      campus: campusValue
    };
  };

  const handleComputeSalary = async () => {
    setError("");
    setSalaryPreview(null);
    const payload = buildSalaryPayload();

    if (!payload.employeeName) {
      setError("Employee name is required for salary computation.");
      return;
    }

    if (!payload.payPeriodStart || !payload.payPeriodEnd) {
      setError("Pay period dates are required.");
      return;
    }

    if (!EMPLOYEE_CATEGORY_OPTIONS.includes(payload.employeeCategory)) {
      setError("Employee category is required.");
      return;
    }

    if (["regular", "cos"].includes(payload.employeeCategory) && payload.salaryGradeAmount <= 0) {
      setError("Salary grade amount must be greater than 0 for regular/COS.");
      return;
    }

    if (payload.employeeCategory === "cos" && payload.workingDays <= 0) {
      setError("Working days must be greater than 0 for COS.");
      return;
    }

    if (payload.employeeCategory === "job_order" && payload.dailyRate <= 0) {
      setError("Daily rate must be greater than 0 for job order.");
      return;
    }

    try {
      const res = await fetch(`${API}/api/accounting/salaries/compute`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.message || data.error || "Failed to compute salary.");
        return;
      }

      setSalaryPreview(data.computation ? { ...data.computation, ...(data.leavePayroll || {}) } : null);
    } catch {
      setError("Connection error while computing salary.");
    }
  };

  const handleSaveSalary = async (event) => {
    event.preventDefault();
    setError("");
    setSuccess("");

    const payload = buildSalaryPayload();

    if (!payload.employeeName) {
      setError("Employee name is required.");
      return;
    }

    if (!payload.payPeriodStart || !payload.payPeriodEnd) {
      setError("Pay period start and end are required.");
      return;
    }

    if (!EMPLOYEE_CATEGORY_OPTIONS.includes(payload.employeeCategory)) {
      setError("Employee category is required.");
      return;
    }

    if (["regular", "cos"].includes(payload.employeeCategory) && payload.salaryGradeAmount <= 0) {
      setError("Salary grade amount must be greater than 0 for regular/COS.");
      return;
    }

    if (payload.employeeCategory === "cos" && payload.workingDays <= 0) {
      setError("Working days must be greater than 0 for COS.");
      return;
    }

    if (payload.employeeCategory === "job_order" && payload.dailyRate <= 0) {
      setError("Daily rate must be greater than 0 for job order.");
      return;
    }

    setSalarySaving(true);

    try {
      const endpoint = editingSalary
        ? `${API}/api/accounting/salaries/${editingSalary.id}`
        : `${API}/api/accounting/salaries`;

      const method = editingSalary ? "PUT" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.message || data.error || "Failed to save salary record.");
        return;
      }

      setSuccess(editingSalary ? "Salary record updated." : "Salary record created.");
      resetSalaryForm();
      await fetchData();
    } catch {
      setError("Connection error while saving salary record.");
    } finally {
      setSalarySaving(false);
    }
  };

  const handleDeleteSalary = async (record) => {
    setSalaryDeletingId(record.id);
    setError("");
    setSuccess("");

    try {
      const res = await fetch(`${API}/api/accounting/salaries/${record.id}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.message || data.error || "Failed to delete salary record.");
        return;
      }

      setSuccess("Salary record deleted.");
      setPendingSalaryDelete(null);

      if (editingSalary?.id === record.id) {
        resetSalaryForm();
      }

      await fetchData();
    } catch {
      setError("Connection error while deleting salary record.");
    } finally {
      setSalaryDeletingId(null);
    }
  };

  if (pageLoading) {
    return <PageSkeleton dark={isDarkMode} type="dashboard" />;
  }

  return (
    <div className={`ui-shell ${isDarkMode ? "ui-dark" : ""} min-h-screen p-3 md:p-4 ${isDarkMode ? "bg-slate-950" : "bg-slate-100"}`}>
      {isSidebarOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setIsSidebarOpen(false)}></div>

          <aside className={`ui-sidebar absolute left-0 top-0 h-full w-80 overflow-y-auto border-r shadow-2xl ${
            isDarkMode ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"
          }`}>
            <div
              className={`px-5 py-6 border-b ${
                isDarkMode ? "border-slate-800 bg-gradient-to-br from-green-950 to-slate-900" : "border-slate-200 bg-gradient-to-br from-green-50 via-white to-amber-50"
              }`}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1"><SidebarBranding dark={isDarkMode} /></div>
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(false)}
                  className={`p-2 rounded-xl border transition-colors ${
                    isDarkMode ? "border-slate-700 text-slate-200 hover:bg-slate-800" : "border-slate-300 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

            </div>

            <div className="p-4">
            <nav className="ui-nav space-y-2">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = location.pathname === item.to;

                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setIsSidebarOpen(false)}
                      className={`ui-nav-link ${isActive ? "is-active" : ""} group flex items-center gap-3 rounded-xl border px-3 py-3 transition-all ${
                        isActive
                          ? "border-green-600 bg-green-600 text-white shadow-lg shadow-green-600/20"
                          : isDarkMode
                            ? "border-slate-800 bg-slate-800/40 text-slate-200 hover:border-slate-700 hover:bg-slate-800"
                            : "border-slate-200 bg-slate-50 text-slate-700 hover:border-green-200 hover:bg-green-50"
                      }`}
                    >
                      <span className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
                        isActive
                          ? "bg-white/20"
                          : isDarkMode
                            ? "bg-slate-700 text-slate-200 group-hover:bg-slate-700"
                            : "bg-white text-slate-600 group-hover:bg-green-100"
                      }`}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <span className="text-sm font-medium">{item.label}</span>
                    </Link>
                  );
                })}
              </nav>

              <button
                type="button"
                onClick={handleLogout}
                className="w-full mt-4 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-medium transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Logout
              </button>
            </div>
          </aside>
        </div>
      )}

      <div className="ui-layout max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-[288px_minmax(0,1fr)] gap-4 items-start">
        <aside className={`ui-sidebar sticky top-4 hidden h-[calc(100vh-2rem)] max-h-[calc(100vh-2rem)] self-start overflow-y-auto rounded-3xl border shadow-sm md:block ${
          isDarkMode ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"
        }`}>
          <div className={`px-5 py-6 border-b ${isDarkMode ? "border-slate-800 bg-gradient-to-br from-green-950 to-slate-900" : "border-slate-200 bg-gradient-to-br from-green-50 via-white to-amber-50"}`}>
            <SidebarBranding dark={isDarkMode} />
          </div>

          <div className="p-4">
            <nav className="ui-nav space-y-2">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = location.pathname === item.to;

                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`ui-nav-link ${isActive ? "is-active" : ""} group flex items-center gap-3 rounded-xl border px-3 py-3 transition-all ${
                      isActive
                        ? "border-green-600 bg-green-600 text-white shadow-lg shadow-green-600/20"
                        : isDarkMode
                          ? "border-slate-800 bg-slate-800/40 text-slate-200 hover:border-slate-700 hover:bg-slate-800"
                          : "border-slate-200 bg-slate-50 text-slate-700 hover:border-green-200 hover:bg-green-50"
                    }`}
                  >
                    <span className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
                      isActive
                        ? "bg-white/20"
                        : isDarkMode
                          ? "bg-slate-700 text-slate-200 group-hover:bg-slate-700"
                          : "bg-white text-slate-600 group-hover:bg-green-100"
                    }`}>
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="text-sm font-medium">{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full mt-4 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-medium transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Logout
            </button>
          </div>
        </aside>

        <main className={`ui-main rounded-2xl shadow-sm overflow-hidden border ${
          isDarkMode ? "bg-slate-800 border-slate-700" : "bg-white border-slate-200"
        }`}>
          <div className="px-6 pt-4 md:hidden">
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                className={`inline-flex items-center justify-center p-2 rounded-lg border ${
                  isDarkMode
                    ? "bg-slate-700 border-slate-600 text-slate-200"
                    : "bg-white border-slate-300 text-slate-700"
                }`}
                aria-label="Open navigation menu"
              >
                <Menu className="w-4 h-4" />
              </button>
          </div>

          <div className="p-6 md:p-8 space-y-6">
            <div>
              <h1 className={`text-2xl md:text-3xl font-bold inline-flex items-center gap-2 ${isDarkMode ? "text-white" : "text-slate-900"}`}>
                <Wallet className="w-7 h-7 text-emerald-600" />
                Accounting Management
              </h1>
              <p className={`mt-2 text-sm ${isDarkMode ? "text-slate-400" : "text-slate-600"}`}>
                Manage office salary computation and payroll records.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label className={`text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>Month</label>
                <select
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                >
                  {Array.from({ length: 12 }, (_, index) => String(index + 1)).map((value) => (
                    <option key={value} value={value}>{value}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className={`text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>Year</label>
                <input
                  type="number"
                  value={year}
                  onChange={(event) => setYear(event.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                  placeholder="Year"
                />
              </div>

              <div className="space-y-1">
                <label className={`text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>Office</label>
                <select
                  value={officeFilter}
                  onChange={(event) => setOfficeFilter(event.target.value)}
                  className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                >
                  <option value="all">All Offices</option>
                  {OFFICE_OPTIONS.map((office) => (
                    <option key={office.value} value={office.value}>{office.label}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className={`text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>Search</label>
                <input
                  type="text"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search employee/biometric ID"
                  className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                />
              </div>
            </div>

            {(error || success) && (
              <div className="space-y-2">
                {error && (
                  <div className={`rounded-lg border px-4 py-3 text-sm ${isDarkMode ? "border-red-500/40 bg-red-500/10 text-red-300" : "border-red-200 bg-red-50 text-red-700"}`}>
                    {error}
                  </div>
                )}
                {success && (
                  <div className={`rounded-lg border px-4 py-3 text-sm ${isDarkMode ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
                    {success}
                  </div>
                )}
              </div>
            )}

            <div className="rounded-xl border p-4 space-y-4 border-indigo-300/50 bg-indigo-50/40">
              <h2 className={`text-lg font-semibold ${isDarkMode ? "text-white" : "text-slate-900"}`}>Salary Computation & Management</h2>

              <div className="grid grid-cols-1 xl:grid-cols-[420px_1fr] gap-4">
                <form onSubmit={handleSaveSalary} className={`rounded-xl border p-4 space-y-3 ${isDarkMode ? "border-slate-700 bg-slate-800/40" : "border-slate-200 bg-white"}`}>
                  <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-2">
                    <div className="space-y-1">
                      <label className={`text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>Salary Profile</label>
                      <select
                        value={selectedProfileBiometricId}
                        onChange={(event) => {
                          const biometricId = event.target.value;
                          setSelectedProfileBiometricId(biometricId);

                          const profile = salaryProfiles.find((item) => item.employeeBiometricId === biometricId);

                          if (profile) {
                            setSalaryEmployeeName(profile.employeeName || "");
                            setSalaryEmployeeBiometricId(profile.employeeBiometricId || "");
                            setSalaryCategory(profile.employeeCategory || "regular");
                            setSalaryGrade(profile.salaryGrade || "");
                            setSalaryGradeAmount(String(profile.salaryGradeAmount || "0"));
                            setSalaryDailyRate(String(profile.dailyRate || "0"));
                            setSalaryAllowance(String(profile.defaultAllowance || "0"));
                            setSalaryTax(String(profile.defaultTaxDeduction || "0"));
                            setSalarySss(String(profile.defaultSssDeduction || "0"));
                            setSalaryGsis(String(profile.defaultGsisDeduction || "0"));
                            setSalaryPhilhealth(String(profile.defaultPhilhealthDeduction || "0"));
                            setSalaryPagibig(String(profile.defaultPagibigDeduction || "0"));
                            setSalaryOtherDeduction(String(profile.defaultOtherDeduction || "0"));
                            setSalaryAutoGovernmentDeductions(profile.autoGovernmentDeductions !== false);
                            setSalaryDeductionOptions(profile.deductionOptions || {});
                            setSalaryOffice(profile.campus || salaryOffice);
                          }
                        }}
                        className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                      >
                        <option value="">Select salary profile</option>
                        {salaryProfiles.map((profile) => (
                          <option key={profile.id} value={profile.employeeBiometricId}>
                            {profile.employeeName} ({profile.employeeBiometricId})
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={handleAutofillSalary}
                      disabled={autofillingSalary}
                      className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-sm"
                    >
                      {autofillingSalary ? "Auto-filling..." : "Auto-fill Days"}
                    </button>
                  </div>

                  <div className="space-y-1">
                    <label className={`text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>Employee Name</label>
                    <input
                      type="text"
                      value={salaryEmployeeName}
                      onChange={(event) => setSalaryEmployeeName(event.target.value)}
                      placeholder="Employee name"
                      className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className={`text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>Biometric ID</label>
                    <input
                      type="text"
                      value={salaryEmployeeBiometricId}
                      onChange={(event) => setSalaryEmployeeBiometricId(event.target.value)}
                      placeholder="Biometric ID"
                      className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={salaryCategory}
                      onChange={(event) => setSalaryCategory(event.target.value)}
                      aria-label="Employee category"
                      className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                    >
                      {EMPLOYEE_CATEGORY_OPTIONS.map((category) => (
                        <option key={category} value={category}>{category}</option>
                      ))}
                    </select>

                    {salaryCategory === "job_order" ? (
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={salaryDailyRate}
                        onChange={(event) => setSalaryDailyRate(event.target.value)}
                        aria-label="Daily rate"
                        placeholder="Daily rate"
                        className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                      />
                    ) : (
                      <input
                        type="text"
                        value={salaryAssigned ? salaryAssigned.label : salaryGrade}
                        onChange={(event) => setSalaryGrade(event.target.value)}
                        readOnly={Boolean(salaryAssigned)}
                        aria-label="Salary grade"
                        placeholder="Salary grade (e.g. SG-11)"
                        className={`w-full px-3 py-2 rounded-lg border text-sm ${salaryAssigned ? "cursor-not-allowed opacity-80" : ""} ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                      />
                    )}
                  </div>

                  {salaryCategory !== "job_order" ? (
                    <>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={salaryAssigned ? String(salaryAssigned.monthlySalary) : salaryGradeAmount}
                        onChange={(event) => setSalaryGradeAmount(event.target.value)}
                        readOnly={Boolean(salaryAssigned)}
                        aria-label="Salary grade amount"
                        placeholder="Salary grade amount"
                        className={`w-full px-3 py-2 rounded-lg border text-sm ${salaryAssigned ? "cursor-not-allowed opacity-80" : ""} ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                      />
                      {salaryAssigned && (
                        <p className={`rounded-lg px-3 py-2 text-xs ${isDarkMode ? "bg-violet-500/10 text-violet-200" : "bg-violet-50 text-violet-800"}`}>
                          Assigned by HR: <strong>{salaryAssigned.label}</strong> · {formatMoney(salaryAssigned.monthlySalary)}/month ({salaryAssigned.trancheLabel}{Number(salaryAssigned.adoptionRate) < 100 ? `, ${salaryAssigned.adoptionRate}%` : ""}). Payroll prices it from the schedule in effect on the pay period start date.
                        </p>
                      )}
                    </>
                  ) : null}

                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={salaryPresentDays}
                      onChange={(event) => setSalaryPresentDays(event.target.value)}
                      aria-label="Present days"
                      placeholder={salaryCategory === "job_order" ? "Rendered days" : "Present days"}
                      className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                    />

                    {salaryCategory === "cos" ? (
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={salaryWorkingDays}
                        onChange={(event) => setSalaryWorkingDays(event.target.value)}
                        aria-label="Working days"
                        placeholder="Working days"
                        className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                      />
                    ) : (
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={salaryAbsentDays}
                        onChange={(event) => setSalaryAbsentDays(event.target.value)}
                        aria-label="Absent days"
                        placeholder="Absent days"
                        className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                      />
                    )}
                  </div>

                  {salaryCategory === "cos" && (
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={salaryAbsentDays}
                        onChange={(event) => setSalaryAbsentDays(event.target.value)}
                        aria-label="Absent days"
                        placeholder="Absent days"
                        className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                      />
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={salaryHolidayDays}
                        onChange={(event) => setSalaryHolidayDays(event.target.value)}
                        aria-label="Holiday days"
                        placeholder="Holiday days (unpaid)"
                        className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className={`text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>Pay Period Start</label>
                      <input
                        type="date"
                        value={salaryPayPeriodStart}
                        onChange={(event) => setSalaryPayPeriodStart(event.target.value)}
                        className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className={`text-xs font-medium ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>Pay Period End</label>
                      <input
                        type="date"
                        value={salaryPayPeriodEnd}
                        onChange={(event) => setSalaryPayPeriodEnd(event.target.value)}
                        className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className={`col-span-2 inline-flex items-center gap-2 text-sm ${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>
                      <input
                        type="checkbox"
                        checked={salaryAutoGovernmentDeductions}
                        onChange={(event) => setSalaryAutoGovernmentDeductions(event.target.checked)}
                      />
                      Auto-calculate government deductions (GSIS, PhilHealth, Pag-IBIG, SSS, BIR tax)
                    </label>
                    <GovernmentDeductionSettings
                      category={salaryCategory}
                      value={salaryDeductionOptions}
                      onChange={setSalaryDeductionOptions}
                      isDarkMode={isDarkMode}
                      config={deductionConfig}
                      disabled={!salaryAutoGovernmentDeductions}
                    />
                    <input type="number" min="0" step="0.01" value={salaryAllowance} onChange={(event) => setSalaryAllowance(event.target.value)} aria-label="Allowance" placeholder="Allowance" className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <input type="number" min="0" step="0.01" value={salaryOvertimeHours} onChange={(event) => setSalaryOvertimeHours(event.target.value)} aria-label="Overtime hours" placeholder="Overtime hours" className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <input type="number" min="0" step="0.01" value={salaryOvertimeRate} onChange={(event) => setSalaryOvertimeRate(event.target.value)} aria-label="Overtime rate" placeholder="Overtime rate" className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <p className={`col-span-2 text-xs font-semibold uppercase tracking-wide ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>
                      Deductions
                    </p>
                    <input type="number" min="0" step="0.01" value={salaryTax} onChange={(event) => setSalaryTax(event.target.value)} aria-label="Withholding tax" placeholder="Withholding tax" disabled={salaryAutoGovernmentDeductions} className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <input type="number" min="0" step="0.01" value={salarySss} onChange={(event) => setSalarySss(event.target.value)} aria-label="SSS deduction" placeholder="SSS deduction" disabled={salaryAutoGovernmentDeductions} className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <input type="number" min="0" step="0.01" value={salaryGsis} onChange={(event) => setSalaryGsis(event.target.value)} aria-label="GSIS deduction" placeholder="GSIS deduction" disabled={salaryAutoGovernmentDeductions} className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <input type="number" min="0" step="0.01" value={salaryPhilhealth} onChange={(event) => setSalaryPhilhealth(event.target.value)} aria-label="PhilHealth deduction" placeholder="PhilHealth deduction" disabled={salaryAutoGovernmentDeductions} className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <input type="number" min="0" step="0.01" value={salaryPagibig} onChange={(event) => setSalaryPagibig(event.target.value)} aria-label="Pag-IBIG deduction" placeholder="Pag-IBIG deduction" disabled={salaryAutoGovernmentDeductions} className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <input type="number" min="0" step="0.01" value={salaryOtherDeduction} onChange={(event) => setSalaryOtherDeduction(event.target.value)} aria-label="Other deduction" placeholder="Other deduction" className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <select value={salaryStatus} onChange={(event) => setSalaryStatus(event.target.value)} aria-label="Salary status" className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}>
                      <option value="pending">pending</option>
                      <option value="paid">paid</option>
                    </select>
                    <select value={salaryOffice} onChange={(event) => setSalaryOffice(event.target.value)} aria-label="Salary office" className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}>
                      {OFFICE_OPTIONS.map((office) => (
                        <option key={office.value} value={office.value}>{office.label}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={handleComputeSalary} className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm">Compute</button>
                    <button type="submit" disabled={salarySaving} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm">
                      {salarySaving ? <Loader className="w-4 h-4 animate-spin" /> : editingSalary ? <Save className="w-4 h-4" /> : <PlusCircle className="w-4 h-4" />}
                      {editingSalary ? "Update Salary" : "Create Salary"}
                    </button>
                    {editingSalary && (
                      <button type="button" onClick={resetSalaryForm} className={`px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}>Cancel</button>
                    )}
                  </div>
                </form>

                <div className={`rounded-xl border overflow-hidden ${isDarkMode ? "border-slate-700 bg-slate-800/40" : "border-slate-200 bg-white"}`}>
                  <div className={`px-4 py-2 text-xs font-semibold uppercase ${isDarkMode ? "bg-slate-800 text-slate-300" : "bg-slate-100 text-slate-600"}`}>
                    Computation Preview
                  </div>
                  <div className="p-4 text-sm space-y-2">
                    {!salaryPreview ? (
                      <p className={`${isDarkMode ? "text-slate-400" : "text-slate-500"}`}>Click Compute to preview salary breakdown.</p>
                    ) : (
                      <>
                        {salaryPreview.employeeLinked !== undefined && <>
                          {salaryPreview.employeeLinked === false && <p className="rounded-lg bg-rose-50 p-2 text-rose-800">Leave Tracking is not linked to this biometric ID. Check the employee account biometric ID before computing payroll.</p>}
                          {salaryPreview.officialTime && (
                            <div className={`rounded-lg border p-3 text-xs ${isDarkMode ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-100" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>
                              <p><span className="font-semibold">Official time ({SOURCE_LABELS[salaryPreview.officialTime.source]?.toLowerCase() || "default"}):</span> {salaryPreview.officialTime.label || describeOfficialTime(salaryPreview.officialTime)}</p>
                              <p className="mt-0.5">
                                {salaryPreview.workingDays} scheduled workday(s) in this period; rest days are not counted as absences.
                                {Number(salaryPreview.dayEquivalent || 1) !== 1 && ` Each workday counts as ${Number(salaryPreview.dayEquivalent).toFixed(2)} standard 8-hour days.`}
                              </p>
                              {Number(salaryPreview.undertimeMinutes || 0) > 0 && (
                                <p className="mt-0.5">Tardiness/undertime against official time: {formatDuration(salaryPreview.undertimeMinutes)} on record (shown for reference, not deducted automatically).</p>
                              )}
                            </div>
                          )}
                          <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>Approved Paid Leave Days: <strong>{Number(salaryPreview.approvedPaidLeaveDays || 0).toFixed(2)}</strong></p>
                          <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>Unpaid Leave Days: <strong>{Number(salaryPreview.unpaidLeaveDays || 0).toFixed(2)}</strong></p>
                          <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>Absent Days: <strong>{Number(salaryPreview.absentDays || 0).toFixed(2)}</strong></p>
                          <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>Absence Deduction: <strong>{formatMoney(salaryPreview.absenceDeduction || 0)}</strong></p>
                          <div className={`rounded-lg border p-3 ${isDarkMode ? "border-slate-700 bg-slate-900/50" : "border-slate-200 bg-slate-50"}`}>
                            <p className={`font-semibold ${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>Leave records checked for this pay period</p>
                            {!salaryPreview.leaveEntries?.length ? <p className="mt-1 text-xs text-slate-500">No approved or pending leave overlaps this period.</p> : <ul className="mt-2 space-y-1.5">{salaryPreview.leaveEntries.map((leave, index) => <li key={`${leave.leaveType}-${leave.startDate}-${index}`} className={`text-xs ${isDarkMode ? "text-slate-300" : "text-slate-600"}`}><span className="font-semibold capitalize">{String(leave.leaveType || "leave").replaceAll("_", " ")}</span> · {leave.startDate}{leave.endDate !== leave.startDate ? ` to ${leave.endDate}` : ""} · <span className="capitalize">{leave.status}</span> · {leave.payType === "without_pay" ? "Without pay" : "With pay"}{(leave.startDayFraction < 1 || leave.endDayFraction < 1) && " · partial day"}</li>)}</ul>}
                          </div>
                          {(Number(salaryPreview.pendingLeaveDays || 0) > 0 || Number(salaryPreview.unresolvedAttendanceDays || 0) > 0) && <p className="rounded-lg bg-amber-50 p-2 text-amber-800">HR verification required: {Number(salaryPreview.pendingLeaveDays || 0).toFixed(2)} pending leave day(s), {Number(salaryPreview.unresolvedAttendanceDays || 0).toFixed(2)} unresolved attendance day(s).</p>}
                          {Number(salaryPreview.inferredAbsentDays || 0) > 0 && <p className="rounded-lg bg-blue-50 p-2 text-blue-800">Days without attendance were treated as absent after checking approved and pending Leave Tracking records.</p>}
                          <p className="text-xs text-slate-500">This preview checks Leave Tracking again every 10 seconds while the payroll form is open.</p>
                        </>}
                        {salaryPreview.salaryGrade && salaryPreview.employeeCategory !== "job_order" && (
                          <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>Salary Grade: <strong>{salaryPreview.salaryGrade}</strong> · {formatMoney(salaryPreview.salaryGradeAmount)}/month</p>
                        )}
                        <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>Computed Basic Pay: <strong>{formatMoney(salaryPreview.basicSalary)}</strong></p>
                        <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>Gross Salary: <strong>{formatMoney(salaryPreview.grossSalary)}</strong></p>
                        <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>Overtime Pay: <strong>{formatMoney(salaryPreview.overtimePay)}</strong></p>
                        <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>{salaryPreview.employeeCategory && salaryPreview.employeeCategory !== "regular" && salaryPreview.autoGovernmentDeductions ? "Tax (EWT + percentage tax)" : "Withholding Tax"}: <strong>{formatMoney(salaryPreview.taxDeduction)}</strong></p>
                        <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>SSS: <strong>{formatMoney(salaryPreview.sssDeduction)}</strong></p>
                        <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>GSIS: <strong>{formatMoney(salaryPreview.gsisDeduction)}</strong></p>
                        <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>PhilHealth: <strong>{formatMoney(salaryPreview.philhealthDeduction)}</strong></p>
                        <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>Pag-IBIG: <strong>{formatMoney(salaryPreview.pagibigDeduction)}</strong></p>
                        <p className={`${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>Total Deduction: <strong>{formatMoney(salaryPreview.totalDeduction)}</strong></p>
                        <p className={`${isDarkMode ? "text-emerald-300" : "text-emerald-700"}`}>Net Salary: <strong>{formatMoney(salaryPreview.netSalary)}</strong></p>
                        <GovernmentDeductionBreakdown breakdown={salaryPreview.deductionBreakdown} isDarkMode={isDarkMode} />
                      </>
                    )}
                  </div>

                  <div className={`grid grid-cols-[1.2fr_.8fr_.8fr_.8fr_.8fr_.8fr] gap-3 px-4 py-2 text-xs font-semibold uppercase border-t ${isDarkMode ? "border-slate-700 bg-slate-800 text-slate-300" : "border-slate-200 bg-slate-100 text-slate-600"}`}>
                    <span>Employee</span>
                    <span>Category</span>
                    <span>Office</span>
                    <span>Status</span>
                    <span className="text-right">Net Salary</span>
                    <span className="text-right">Actions</span>
                  </div>

                  <div className={`max-h-[360px] overflow-y-auto ${isDarkMode ? "bg-slate-900/20" : "bg-white"}`}>
                    {salaryRecords.length === 0 ? (
                      <div className={`px-4 py-6 text-sm ${isDarkMode ? "text-slate-400" : "text-slate-500"}`}>No salary records found.</div>
                    ) : salaryRecords.map((record) => (
                        <div key={record.id} className={`grid grid-cols-[1.2fr_.8fr_.8fr_.8fr_.8fr_.8fr] gap-3 px-4 py-3 text-sm border-t first:border-t-0 ${isDarkMode ? "border-slate-700 text-slate-200" : "border-slate-200 text-slate-700"}`}>
                          <div>
                            <p className="font-medium">{record.employeeName}</p>
                            <p className={`text-xs ${isDarkMode ? "text-slate-400" : "text-slate-500"}`}>{record.payPeriodStart} to {record.payPeriodEnd}</p>
                          </div>
                          <span className="capitalize">{record.employeeCategory || "regular"}</span>
                          <span>{formatOfficeLabel(record.campus)}</span>
                          <span className="capitalize">{record.status}</span>
                          <span className="text-right font-semibold">{formatMoney(record.netSalary)}</span>
                          <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                            <button type="button" onClick={() => applyEditingSalary(record)} className="text-xs px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white">Edit</button>
                            <button type="button" onClick={() => setPendingSalaryDelete(record)} disabled={salaryDeletingId === record.id} aria-label={`Delete salary record for ${record.employeeName}`} className="text-xs px-2.5 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60">
                              {salaryDeletingId === record.id ? <Loader className="w-3 h-3 animate-spin inline-block" /> : <Trash2 className="w-3 h-3 inline-block" />}
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border p-4 space-y-4 border-emerald-300/50 bg-emerald-50/40">
              <h2 className={`text-lg font-semibold ${isDarkMode ? "text-white" : "text-slate-900"}`}>Employee Salary Profiles</h2>
              <p className={`text-sm ${isDarkMode ? "text-slate-300" : "text-slate-600"}`}>
                Save employee category and salary defaults once. Accounting can then auto-fill salary and attendance-based day counts.
              </p>

              <div className="grid grid-cols-1 xl:grid-cols-[420px_1fr] gap-4">
                <form onSubmit={handleSaveProfile} className={`rounded-xl border p-4 space-y-3 ${isDarkMode ? "border-slate-700 bg-slate-800/40" : "border-slate-200 bg-white"}`}>
                  <select
                    required
                    value={profileEmployeeBiometricId}
                    onChange={(event) => selectProfileEmployee(event.target.value)}
                    aria-label="Select employee by biometric ID"
                    disabled={Boolean(editingProfile)}
                    className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                  >
                    <option value="">Select employee by biometric ID</option>
                    {profileEmployeeOptions.map((employee) => (
                      <option key={employee.id} value={employee.employeeBiometricId}>
                        {employee.employeeBiometricId} — {employee.employeeName}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={profileEmployeeName}
                    readOnly
                    aria-label="Selected employee name"
                    placeholder={employeeOptions.length ? "Employee name fills after selection" : "No employees with a biometric ID found"}
                    className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-slate-50 border-slate-300 text-slate-700"}`}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={profileCategory}
                      onChange={(event) => setProfileCategory(event.target.value)}
                      aria-label="Profile employee category"
                      className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                    >
                      {EMPLOYEE_CATEGORY_OPTIONS.map((category) => (
                        <option key={category} value={category}>{category}</option>
                      ))}
                    </select>
                    <select
                      value={profileOffice}
                      onChange={(event) => setProfileOffice(event.target.value)}
                      aria-label="Profile office"
                      className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`}
                    >
                      {OFFICE_OPTIONS.map((office) => (
                        <option key={office.value} value={office.value}>{office.label}</option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className={`col-span-2 inline-flex items-center gap-2 text-sm ${isDarkMode ? "text-slate-200" : "text-slate-700"}`}>
                      <input
                        type="checkbox"
                        checked={profileAutoGovernmentDeductions}
                        onChange={(event) => setProfileAutoGovernmentDeductions(event.target.checked)}
                      />
                      Auto-calculate government deductions by default
                    </label>
                    <GovernmentDeductionSettings
                      category={profileCategory}
                      value={profileDeductionOptions}
                      onChange={setProfileDeductionOptions}
                      isDarkMode={isDarkMode}
                      config={deductionConfig}
                      disabled={!profileAutoGovernmentDeductions}
                    />
                    {profileCategory === "job_order" ? (
                      <input type="number" min="0" step="0.01" value={profileDailyRate} onChange={(event) => setProfileDailyRate(event.target.value)} aria-label="Profile daily rate" placeholder="Daily rate" className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    ) : (
                      <input type="text" value={profileAssigned ? profileAssigned.label : profileSalaryGrade} readOnly={Boolean(profileAssigned)} onChange={(event) => setProfileSalaryGrade(event.target.value)} aria-label="Profile salary grade" placeholder="Salary grade" className={`w-full px-3 py-2 rounded-lg border text-sm ${profileAssigned ? "cursor-not-allowed opacity-80" : ""} ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    )}
                    <input type="number" min="0" step="0.01" value={profileAssigned ? String(profileAssigned.monthlySalary) : profileSalaryGradeAmount} readOnly={Boolean(profileAssigned)} onChange={(event) => setProfileSalaryGradeAmount(event.target.value)} aria-label="Profile salary grade amount" placeholder="Salary grade amount" className={`w-full px-3 py-2 rounded-lg border text-sm ${profileAssigned ? "cursor-not-allowed opacity-80" : ""} ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    {profileAssigned && (
                      <p className={`col-span-2 rounded-lg px-3 py-2 text-xs ${isDarkMode ? "bg-violet-500/10 text-violet-200" : "bg-violet-50 text-violet-800"}`}>
                        Salary grade assigned by HR: <strong>{profileAssigned.label}</strong> · {formatMoney(profileAssigned.monthlySalary)}/month. Change it from the Employees page.
                      </p>
                    )}
                    <input type="number" min="0" step="0.01" value={profileAllowance} onChange={(event) => setProfileAllowance(event.target.value)} aria-label="Profile default allowance" placeholder="Default allowance" className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <p className={`col-span-2 text-xs font-semibold uppercase tracking-wide ${isDarkMode ? "text-slate-300" : "text-slate-700"}`}>
                      Default Deductions
                    </p>
                    <input type="number" min="0" step="0.01" value={profileTax} onChange={(event) => setProfileTax(event.target.value)} aria-label="Profile default withholding tax" placeholder="Default withholding tax" disabled={profileAutoGovernmentDeductions} className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <input type="number" min="0" step="0.01" value={profileSss} onChange={(event) => setProfileSss(event.target.value)} aria-label="Profile default SSS" placeholder="Default SSS" disabled={profileAutoGovernmentDeductions} className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <input type="number" min="0" step="0.01" value={profileGsis} onChange={(event) => setProfileGsis(event.target.value)} aria-label="Profile default GSIS" placeholder="Default GSIS" disabled={profileAutoGovernmentDeductions} className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <input type="number" min="0" step="0.01" value={profilePhilhealth} onChange={(event) => setProfilePhilhealth(event.target.value)} aria-label="Profile default PhilHealth" placeholder="Default PhilHealth" disabled={profileAutoGovernmentDeductions} className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <input type="number" min="0" step="0.01" value={profilePagibig} onChange={(event) => setProfilePagibig(event.target.value)} aria-label="Profile default Pag-IBIG" placeholder="Default Pag-IBIG" disabled={profileAutoGovernmentDeductions} className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                    <input type="number" min="0" step="0.01" value={profileOtherDeduction} onChange={(event) => setProfileOtherDeduction(event.target.value)} aria-label="Profile default other deduction" placeholder="Default other deduction" className={`w-full px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "bg-slate-700 border-slate-600 text-white" : "bg-white border-slate-300 text-slate-900"}`} />
                  </div>

                  <div className="flex gap-2">
                    <button type="submit" disabled={profileSaving} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm">
                      {profileSaving ? <Loader className="w-4 h-4 animate-spin" /> : editingProfile ? <Save className="w-4 h-4" /> : <PlusCircle className="w-4 h-4" />}
                      {editingProfile ? "Update Profile" : "Create Profile"}
                    </button>
                    {editingProfile && (
                      <button type="button" onClick={resetProfileForm} className={`px-3 py-2 rounded-lg border text-sm ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}>Cancel</button>
                    )}
                  </div>
                </form>

                <div className={`rounded-xl border overflow-hidden ${isDarkMode ? "border-slate-700 bg-slate-800/40" : "border-slate-200 bg-white"}`}>
                  <div className={`grid grid-cols-[1.2fr_.8fr_.8fr_.8fr] gap-3 px-4 py-2 text-xs font-semibold uppercase ${isDarkMode ? "bg-slate-800 text-slate-300" : "bg-slate-100 text-slate-600"}`}>
                    <span>Employee</span>
                    <span>Category</span>
                    <span>Office</span>
                    <span className="text-right">Actions</span>
                  </div>
                  <div className={`max-h-[360px] overflow-y-auto ${isDarkMode ? "bg-slate-900/20" : "bg-white"}`}>
                    {salaryProfiles.length === 0 ? (
                      <div className={`px-4 py-6 text-sm ${isDarkMode ? "text-slate-400" : "text-slate-500"}`}>No salary profiles yet.</div>
                    ) : (
                      salaryProfiles.map((profile) => (
                        <div key={profile.id} className={`grid grid-cols-[1.2fr_.8fr_.8fr_.8fr] gap-3 px-4 py-3 text-sm border-t first:border-t-0 ${isDarkMode ? "border-slate-700 text-slate-200" : "border-slate-200 text-slate-700"}`}>
                          <div>
                            <p className="font-medium">{profile.employeeName}</p>
                            <p className={`text-xs ${isDarkMode ? "text-slate-400" : "text-slate-500"}`}>{profile.employeeBiometricId}</p>
                          </div>
                          <span className="capitalize">{profile.employeeCategory}</span>
                          <span>{formatOfficeLabel(profile.campus)}</span>
                          <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                            <button type="button" onClick={() => applyEditingProfile(profile)} className="text-xs px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white">Edit</button>
                            <button type="button" onClick={() => handleDeleteProfile(profile)} disabled={profileDeletingId === profile.id} className="text-xs px-2.5 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60">
                              {profileDeletingId === profile.id ? <Loader className="w-3 h-3 animate-spin inline-block" /> : <Trash2 className="w-3 h-3 inline-block" />}
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>

      {pendingSalaryDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4" onClick={(event) => {
          if (event.target === event.currentTarget && salaryDeletingId !== pendingSalaryDelete.id) setPendingSalaryDelete(null);
        }}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="delete-salary-title" className={`w-full max-w-md overflow-hidden rounded-xl shadow-2xl ${isDarkMode ? "bg-slate-900 text-white" : "bg-white text-slate-800"}`}>
            <header className="flex items-center justify-between bg-gradient-to-r from-blue-950 to-blue-600 px-4 py-3 text-white">
              <div className="flex items-center gap-3">
                <span className="rounded-full bg-blue-500/30 p-2"><Trash2 className="h-5 w-5" /></span>
                <div className="h-7 border-l border-white/40" />
                <h2 id="delete-salary-title" className="font-semibold">Delete Salary Record</h2>
              </div>
              <button type="button" onClick={() => setPendingSalaryDelete(null)} disabled={salaryDeletingId === pendingSalaryDelete.id} aria-label="Close delete confirmation" className="rounded p-1 hover:bg-white/15 disabled:opacity-50"><X className="h-5 w-5" /></button>
            </header>
            <div className="flex gap-3 p-5">
              <span className="mt-1 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-700"><AlertTriangle className="h-7 w-7" /></span>
              <div className="min-w-0 flex-1">
                <p>Are you sure you want to delete this salary record for <strong>{pendingSalaryDelete.employeeName}</strong>?</p>
                <div className="mt-3 flex gap-2 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>This action cannot be undone. The salary record will be permanently removed from the system.</p>
                </div>
              </div>
            </div>
            <footer className={`flex justify-end gap-2 border-t px-4 py-3 ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
              <button type="button" onClick={() => setPendingSalaryDelete(null)} disabled={salaryDeletingId === pendingSalaryDelete.id} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-800" : "border-slate-300 text-slate-700 hover:bg-slate-50"}`}><X className="h-4 w-4" /> Cancel</button>
              <button type="button" onClick={() => handleDeleteSalary(pendingSalaryDelete)} disabled={salaryDeletingId === pendingSalaryDelete.id} className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-sm text-white hover:bg-rose-700 disabled:opacity-60">{salaryDeletingId === pendingSalaryDelete.id ? <Loader className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Delete</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
