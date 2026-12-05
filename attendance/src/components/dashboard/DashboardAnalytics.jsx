import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlarmClock,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  CalendarDays,
  CircleAlert,
  Clock3,
  Fingerprint,
  Hourglass,
  RefreshCw,
  TrendingUp,
  UserCheck,
  Users,
  Wallet
} from "lucide-react";
import { Donut, SegmentBar, Sparkline, StackedColumns } from "./Charts";
import { getAuthToken } from "../../utils/authSession";
import { formatDepartmentLabel } from "../../utils/departments";

const COLORS = {
  onTime: "#10b981",
  late: "#f59e0b",
  absent: "#ef4444",
  onLeave: "#0ea5e9",
  regular: "#10b981",
  cos: "#6366f1",
  job_order: "#f59e0b",
  unassigned: "#94a3b8",
  net: "#10b981",
  deductions: "#f59e0b"
};
const PERIODS = [7, 30, 90];
const CATEGORY_LABELS = { regular: "Regular / Plantilla", cos: "Contract of Service", job_order: "Job Order", unassigned: "Not set" };
const LEAVE_LABELS = { annual: "Vacation", sick: "Sick", emergency: "Emergency", maternity: "Maternity", paternity: "Paternity", other: "Other" };
const ARRANGEMENT_LABELS = { standard: "Standard", compressed: "Compressed", flexitime: "Flexitime", custom: "Custom" };

const peso = (value) => `₱${Number(value || 0).toLocaleString("en-PH", { maximumFractionDigits: 0 })}`;
const compactPeso = (value) => {
  const amount = Number(value || 0);
  if (amount >= 1_000_000) return `₱${(amount / 1_000_000).toFixed(amount >= 10_000_000 ? 0 : 1)}M`;
  if (amount >= 1_000) return `₱${Math.round(amount / 1_000)}k`;
  return `₱${Math.round(amount)}`;
};
const pct = (value) => (value === null || value === undefined ? "—" : `${Number(value).toFixed(Number(value) % 1 === 0 ? 0 : 1)}%`);
const formatDate = (dateKey, options = { month: "short", day: "numeric" }) => (
  dateKey ? new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(new Date(`${dateKey}T00:00:00Z`)) : "—"
);
const formatClock = (value) => {
  if (!value) return "—";
  const [hours, minutes] = String(value).split(":").map(Number);
  if (!Number.isFinite(hours)) return value;
  const suffix = hours >= 12 ? "PM" : "AM";
  return `${((hours + 11) % 12) + 1}:${String(minutes || 0).padStart(2, "0")} ${suffix}`;
};
const monthLabel = (month) => new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

function Card({ dark, className = "", children }) {
  return (
    <section className={`rounded-[1.35rem] border p-4 md:p-5 ${dark ? "border-slate-700 bg-slate-900/50" : "border-slate-200 bg-white/70"} ${className}`}>
      {children}
    </section>
  );
}

function CardHeader({ dark, icon, title, subtitle, action }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-2.5">
        {icon && <span className={`mt-0.5 grid h-8 w-8 place-items-center rounded-xl ${dark ? "bg-slate-800 text-emerald-400" : "bg-emerald-50 text-emerald-600"}`}>{icon}</span>}
        <div>
          <h3 className={`text-sm font-semibold ${dark ? "text-white" : "text-slate-900"}`}>{title}</h3>
          {subtitle && <p className={`text-xs ${dark ? "text-slate-400" : "text-slate-500"}`}>{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

function Legend({ items, dark }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs ${dark ? "text-slate-300" : "text-slate-600"}`}>
      {items.map((item) => (
        <span key={item.label} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: item.color }} />{item.label}</span>
      ))}
    </div>
  );
}

function Delta({ value, unit = " pts", invert = false, dark }) {
  if (value === null || value === undefined) {
    return <span className={`text-xs ${dark ? "text-slate-500" : "text-slate-400"}`}>no prior data</span>;
  }
  if (Math.abs(value) < 0.05) {
    return <span className={`text-xs ${dark ? "text-slate-400" : "text-slate-500"}`}>no change</span>;
  }
  const good = invert ? value < 0 : value > 0;
  const Arrow = value > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${good ? "text-emerald-500" : "text-red-500"}`}>
      <Arrow className="h-3.5 w-3.5" />
      {value > 0 ? "+" : ""}{Number(value).toFixed(Math.abs(value) % 1 === 0 ? 0 : 1)}{unit}
    </span>
  );
}

function Kpi({ dark, icon, label, value, footer, sparkline, tone = "emerald" }) {
  const tones = {
    emerald: dark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-600",
    amber: dark ? "bg-amber-500/15 text-amber-300" : "bg-amber-50 text-amber-600",
    sky: dark ? "bg-sky-500/15 text-sky-300" : "bg-sky-50 text-sky-600",
    red: dark ? "bg-red-500/15 text-red-300" : "bg-red-50 text-red-600",
    indigo: dark ? "bg-indigo-500/15 text-indigo-300" : "bg-indigo-50 text-indigo-600"
  };
  return (
    <div className={`flex min-h-[7.5rem] flex-col justify-between rounded-[1.35rem] border p-4 ${dark ? "border-slate-700 bg-slate-900/50" : "border-slate-200 bg-white/80"}`}>
      <div className="flex items-start justify-between gap-2">
        <p className={`text-xs font-medium ${dark ? "text-slate-400" : "text-slate-500"}`}>{label}</p>
        <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl ${tones[tone]}`}>{icon}</span>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <p className={`text-2xl font-bold tracking-tight ${dark ? "text-white" : "text-slate-900"}`}>{value}</p>
        {sparkline}
      </div>
      <div className="mt-2 min-h-[1.25rem]">{footer}</div>
    </div>
  );
}

function EmptyNote({ dark, children }) {
  return <p className={`rounded-xl border border-dashed px-3 py-6 text-center text-xs ${dark ? "border-slate-700 text-slate-500" : "border-slate-200 text-slate-400"}`}>{children}</p>;
}

function Segmented({ dark, value, options, onChange, ariaLabel, fill = false }) {
  return (
    <div role="group" aria-label={ariaLabel} style={fill ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` } : undefined} className={`${fill ? "grid w-full" : "inline-flex max-w-full flex-wrap"} rounded-lg border p-0.5 ${dark ? "border-slate-600 bg-slate-800" : "border-slate-200 bg-white"}`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
          className={`whitespace-nowrap rounded-md ${fill ? "truncate px-1.5" : "px-2.5"} py-1 text-xs font-semibold transition-colors ${value === option.value
            ? "bg-emerald-600 text-white"
            : dark ? "text-slate-300 hover:bg-slate-700" : "text-slate-600 hover:bg-slate-100"}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function PersonRow({ dark, name, department, right }) {
  return (
    <li className={`flex items-center justify-between gap-3 py-2 text-sm ${dark ? "border-slate-700" : "border-slate-100"}`}>
      <div className="min-w-0">
        <p className={`truncate font-medium ${dark ? "text-slate-100" : "text-slate-800"}`}>{name}</p>
        <p className={`truncate text-xs ${dark ? "text-slate-500" : "text-slate-400"}`}>{formatDepartmentLabel(department)}</p>
      </div>
      <div className="shrink-0 text-right text-xs">{right}</div>
    </li>
  );
}

function LoadingState({ dark }) {
  const block = dark ? "bg-slate-800" : "bg-slate-200/70";
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading analytics">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => <div key={index} className={`h-[7.5rem] animate-pulse rounded-[1.35rem] ${block}`} />)}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className={`h-80 animate-pulse rounded-[1.35rem] xl:col-span-2 ${block}`} />
        <div className={`h-80 animate-pulse rounded-[1.35rem] ${block}`} />
      </div>
    </div>
  );
}

export default function DashboardAnalytics({ isDarkMode: dark = false }) {
  const [days, setDays] = useState(30);
  const [department, setDepartment] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [snapshotTab, setSnapshotTab] = useState("late");
  const [departmentSort, setDepartmentSort] = useState("attendance");
  const [watchTab, setWatchTab] = useState("late");

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    try {
      const params = new URLSearchParams({ days: String(days) });
      if (department) params.set("department", department);
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/analytics/dashboard?${params}`, {
        headers: { Authorization: `Bearer ${getAuthToken()}` }
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message || "Failed to load analytics.");
      setData(body);
      setError("");
    } catch (err) {
      setError(err.message || "Failed to load analytics.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [days, department]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const refresh = () => load({ quiet: true });
    window.addEventListener("attendance-data-updated", refresh);
    const timer = setInterval(refresh, 5 * 60_000);
    return () => {
      window.removeEventListener("attendance-data-updated", refresh);
      clearInterval(timer);
    };
  }, [load]);

  const trendData = useMemo(() => (data?.trend || []).map((day) => ({
    key: day.date,
    label: formatDate(day.date, days > 7 ? { day: "numeric" } : { weekday: "short" }),
    date: day.date,
    muted: !day.hasData || day.expected === 0,
    onTime: day.onTime,
    late: day.late,
    onLeave: day.onLeave,
    absent: day.absent,
    attendanceRate: day.attendanceRate,
    punctualityRate: day.punctualityRate,
    expected: day.expected
  })), [data, days]);

  const departments = useMemo(() => {
    const rows = [...(data?.departmentPerformance || [])].filter((row) => row.headcount > 0);
    const value = (row, key) => (row[key] === null ? -1 : row[key]);
    if (departmentSort === "name") return rows.sort((a, b) => formatDepartmentLabel(a.department).localeCompare(formatDepartmentLabel(b.department)));
    if (departmentSort === "punctuality") return rows.sort((a, b) => value(a, "punctualityRate") - value(b, "punctualityRate"));
    return rows.sort((a, b) => value(a, "attendanceRate") - value(b, "attendanceRate"));
  }, [data, departmentSort]);

  const muted = dark ? "text-slate-400" : "text-slate-500";
  const strong = dark ? "text-white" : "text-slate-900";
  const selectClass = `rounded-lg border px-2.5 py-1.5 text-xs font-medium ${dark ? "border-slate-600 bg-slate-800 text-slate-200" : "border-slate-200 bg-white text-slate-700"}`;

  const toolbar = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className={`text-lg font-semibold ${strong}`}>Workforce analytics</h2>
        <p className={`text-xs ${muted}`}>
          {data
            ? <>Attendance as of <span className="font-semibold">{formatDate(data.referenceDate, { month: "long", day: "numeric", year: "numeric" })}</span> · {formatDate(data.period.start)} – {formatDate(data.period.end)} · {data.dataDays} day{data.dataDays === 1 ? "" : "s"} with uploads</>
            : "Attendance, leave and payroll trends"}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-1.5">
          <span className={`text-xs font-medium ${muted}`}>Department</span>
          <select value={department} onChange={(event) => setDepartment(event.target.value)} className={selectClass}>
            <option value="">{data?.scope?.office ? formatDepartmentLabel(data.scope.office) : "All departments"}</option>
            {(data?.departments || []).length > 1 && data.departments.map((item) => <option key={item} value={item}>{formatDepartmentLabel(item)}</option>)}
          </select>
        </label>
        <Segmented dark={dark} ariaLabel="Period" value={days} onChange={setDays} options={PERIODS.map((value) => ({ value, label: `${value}D` }))} />
        <button
          type="button"
          onClick={() => load({ quiet: true })}
          aria-label="Refresh analytics"
          className={`rounded-lg border p-1.5 ${dark ? "border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"}`}
        >
          <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>
    </div>
  );

  if (loading && !data) {
    return <div className="space-y-4">{toolbar}<LoadingState dark={dark} /></div>;
  }

  if (error && !data) {
    return (
      <div className="space-y-4">
        {toolbar}
        <Card dark={dark}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="inline-flex items-center gap-2 text-sm text-red-500"><CircleAlert className="h-4 w-4" />{error}</p>
            <button type="button" onClick={() => load()} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">Try again</button>
          </div>
        </Card>
      </div>
    );
  }

  const { kpis, snapshot, workforce, leave, watchlist, payroll, arrival } = data;
  const hasAttendance = data.dataDays > 0;
  const snapshotSegments = [
    { label: "On time", value: snapshot.onTime, color: COLORS.onTime },
    { label: "Late", value: snapshot.late, color: COLORS.late },
    { label: "On leave", value: snapshot.onLeave, color: COLORS.onLeave },
    { label: "Absent", value: snapshot.absent, color: COLORS.absent }
  ];
  const ratesWithData = trendData.filter((day) => !day.muted);
  const snapshotLists = {
    late: snapshot.lateList.map((row) => ({ ...row, right: <><p className="font-semibold text-amber-500">{row.lateMinutes} min late</p><p className={muted}>in {formatClock(row.arrival)}</p></> })),
    absent: snapshot.absentList.map((row) => ({ ...row, right: <span className="font-semibold text-red-500">Absent</span> })),
    onLeave: snapshot.onLeaveList.map((row) => ({ ...row, right: <span className="font-semibold text-sky-500">{LEAVE_LABELS[row.leaveType] || "Leave"}</span> }))
  };
  const categorySegments = ["regular", "cos", "job_order", "unassigned"]
    .map((key) => ({ key, label: CATEGORY_LABELS[key], value: workforce.byCategory[key] || 0, color: COLORS[key] }))
    .filter((segment) => segment.key !== "unassigned" || segment.value > 0);
  const maxBand = Math.max(1, ...workforce.salaryBands.map((band) => band.count));
  const maxLeave = Math.max(1, ...leave.byType.map((row) => row.days));
  const medianIndex = arrival.medianArrival
    ? arrival.distribution.findIndex((bin) => Number.isFinite(bin.start) && Number(arrival.medianArrival.slice(0, 2)) * 60 + Number(arrival.medianArrival.slice(3)) < bin.start + 15)
    : -1;

  return (
    <div className="space-y-4">
      {toolbar}

      {data.dataLag > 1 && hasAttendance && (
        <p className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${dark ? "border-amber-500/30 bg-amber-500/10 text-amber-200" : "border-amber-200 bg-amber-50 text-amber-800"}`}>
          <CalendarClock className="h-4 w-4 shrink-0" />
          The latest biometric upload is from {formatDate(data.referenceDate, { month: "long", day: "numeric" })} ({data.dataLag} days ago). Figures cover uploaded days only.
        </p>
      )}
      {!hasAttendance && (
        <p className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${dark ? "border-slate-700 bg-slate-800 text-slate-300" : "border-slate-200 bg-slate-50 text-slate-600"}`}>
          <CircleAlert className="h-4 w-4 shrink-0" />
          No biometric attendance has been uploaded for this period yet. Upload DTR logs under Attendance Records to see attendance analytics.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Kpi
          dark={dark}
          icon={<Users className="h-4 w-4" />}
          label="Active employees"
          value={kpis.headcount.toLocaleString()}
          footer={<span className={`inline-flex items-center gap-1 text-xs ${workforce.withoutBiometric ? "text-amber-500" : muted}`}><Fingerprint className="h-3.5 w-3.5" />{workforce.withoutBiometric ? `${workforce.withoutBiometric} without biometric ID` : "All have biometric IDs"}</span>}
        />
        <Kpi
          dark={dark}
          tone="sky"
          icon={<UserCheck className="h-4 w-4" />}
          label={`Present · ${formatDate(snapshot.date, { weekday: "short", month: "short", day: "numeric" })}`}
          value={<>{snapshot.present}<span className={`text-sm font-medium ${muted}`}> / {snapshot.expected - snapshot.onLeave}</span></>}
          footer={<SegmentBar dark={dark} segments={snapshotSegments} />}
        />
        <Kpi
          dark={dark}
          icon={<TrendingUp className="h-4 w-4" />}
          label="Attendance rate"
          value={pct(kpis.attendanceRate)}
          sparkline={<Sparkline values={ratesWithData.map((day) => day.attendanceRate)} color={COLORS.onTime} />}
          footer={<Delta dark={dark} value={kpis.attendanceRateDelta} />}
        />
        <Kpi
          dark={dark}
          tone="indigo"
          icon={<Clock3 className="h-4 w-4" />}
          label="Punctuality"
          value={pct(kpis.punctualityRate)}
          sparkline={<Sparkline values={ratesWithData.map((day) => day.punctualityRate)} color="#6366f1" />}
          footer={<Delta dark={dark} value={kpis.punctualityRateDelta} />}
        />
        <Kpi
          dark={dark}
          tone="amber"
          icon={<AlarmClock className="h-4 w-4" />}
          label="Average lateness"
          value={<>{kpis.averageLateMinutes}<span className={`text-sm font-medium ${muted}`}> min</span></>}
          footer={<span className="flex flex-wrap items-center gap-x-2"><span className={`text-xs ${muted}`}>{kpis.lateInstances} late arrivals</span><Delta dark={dark} value={kpis.averageLateMinutesDelta} unit=" min" invert /></span>}
        />
        <Kpi
          dark={dark}
          tone="red"
          icon={<Hourglass className="h-4 w-4" />}
          label="Undertime"
          value={<>{kpis.undertimeHours.toLocaleString()}<span className={`text-sm font-medium ${muted}`}> hrs</span></>}
          footer={<Delta dark={dark} value={kpis.undertimeHoursDelta} unit=" hrs" invert />}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card dark={dark} className="xl:col-span-2">
          <CardHeader
            dark={dark}
            icon={<CalendarDays className="h-4 w-4" />}
            title="Daily attendance"
            subtitle="Employees expected per day under their official time"
            action={<Legend dark={dark} items={[{ label: "On time", color: COLORS.onTime }, { label: "Late", color: COLORS.late }, { label: "On leave", color: COLORS.onLeave }, { label: "Absent", color: COLORS.absent }]} />}
          />
          <StackedColumns
            dark={dark}
            data={trendData}
            height={250}
            labelEvery={days === 90 ? 7 : days === 30 ? 2 : 1}
            series={[
              { key: "onTime", label: "On time", color: COLORS.onTime },
              { key: "late", label: "Late", color: COLORS.late },
              { key: "onLeave", label: "On leave", color: COLORS.onLeave },
              { key: "absent", label: "Absent", color: COLORS.absent }
            ]}
            renderTooltip={(day) => (
              <>
                <p className="mb-1 font-semibold">{formatDate(day.date, { weekday: "short", month: "short", day: "numeric" })}</p>
                {day.muted ? <p className={muted}>No uploads or rest day</p> : (
                  <>
                    {[["On time", day.onTime, COLORS.onTime], ["Late", day.late, COLORS.late], ["On leave", day.onLeave, COLORS.onLeave], ["Absent", day.absent, COLORS.absent]].map(([label, value, color]) => (
                      <p key={label} className="flex items-center justify-between gap-3"><span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: color }} />{label}</span><span className="font-semibold">{value}</span></p>
                    ))}
                    <p className={`mt-1 border-t pt-1 ${dark ? "border-slate-600" : "border-slate-100"}`}>Attendance <span className="font-semibold">{pct(day.attendanceRate)}</span></p>
                  </>
                )}
              </>
            )}
          />
        </Card>

        <Card dark={dark}>
          <CardHeader dark={dark} icon={<UserCheck className="h-4 w-4" />} title="Latest day snapshot" subtitle={formatDate(snapshot.date, { weekday: "long", month: "long", day: "numeric" })} />
          <div className="flex items-center gap-4">
            <Donut dark={dark} segments={snapshotSegments} centerValue={pct(snapshot.attendanceRate)} centerLabel="present" size={128} thickness={16} />
            <ul className="flex-1 space-y-1.5 text-sm">
              {snapshotSegments.map((segment) => (
                <li key={segment.label} className="flex items-center justify-between gap-2">
                  <span className={`inline-flex items-center gap-2 ${dark ? "text-slate-300" : "text-slate-600"}`}><span className="h-2.5 w-2.5 rounded-full" style={{ background: segment.color }} />{segment.label}</span>
                  <span className={`font-semibold ${strong}`}>{segment.value}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-4">
            <Segmented
              dark={dark}
              fill
              ariaLabel="Snapshot list"
              value={snapshotTab}
              onChange={setSnapshotTab}
              options={[{ value: "late", label: `Late ${snapshot.late}` }, { value: "absent", label: `Absent ${snapshot.absent}` }, { value: "onLeave", label: `Leave ${snapshot.onLeave}` }]}
            />
            {snapshotLists[snapshotTab].length ? (
              <ul className={`mt-2 divide-y ${dark ? "divide-slate-700" : "divide-slate-100"}`}>
                {snapshotLists[snapshotTab].map((row) => <PersonRow key={row.id} dark={dark} name={row.name} department={row.department} right={row.right} />)}
              </ul>
            ) : <div className="mt-2"><EmptyNote dark={dark}>Nobody in this list.</EmptyNote></div>}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card dark={dark}>
          <CardHeader
            dark={dark}
            icon={<Users className="h-4 w-4" />}
            title="Department performance"
            subtitle="Lowest first · leave is excused"
            action={<Segmented dark={dark} ariaLabel="Sort departments" value={departmentSort} onChange={setDepartmentSort} options={[{ value: "attendance", label: "Attendance" }, { value: "punctuality", label: "Punctuality" }, { value: "name", label: "A–Z" }]} />}
          />
          {departments.length ? (
            <div className="max-h-[22rem] space-y-3 overflow-y-auto pr-1">
              {departments.map((row) => (
                <div key={row.department}>
                  <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                    <span className={`font-medium ${strong}`}>{formatDepartmentLabel(row.department)} <span className={`text-xs font-normal ${muted}`}>· {row.headcount}</span></span>
                    <span className="flex items-center gap-3 text-xs">
                      <span className={muted}>Punctual <span className={`font-semibold ${strong}`}>{pct(row.punctualityRate)}</span></span>
                      <span className={`w-12 text-right font-semibold ${row.attendanceRate !== null && row.attendanceRate < 90 ? "text-red-500" : strong}`}>{pct(row.attendanceRate)}</span>
                    </span>
                  </div>
                  <SegmentBar dark={dark} height={7} segments={[{ label: "On time", value: row.onTime, color: COLORS.onTime }, { label: "Late", value: row.late, color: COLORS.late }, { label: "On leave", value: row.onLeave, color: COLORS.onLeave }, { label: "Absent", value: row.absent, color: COLORS.absent }]} />
                </div>
              ))}
            </div>
          ) : <EmptyNote dark={dark}>No departments in scope.</EmptyNote>}
        </Card>

        <Card dark={dark}>
          <CardHeader
            dark={dark}
            icon={<Clock3 className="h-4 w-4" />}
            title="Arrival times"
            subtitle={arrival.arrivals ? `${arrival.arrivals.toLocaleString()} time-ins · median ${formatClock(arrival.medianArrival)}` : "First time-in of each day"}
          />
          {arrival.arrivals ? (
            <StackedColumns
              dark={dark}
              height={170}
              data={arrival.distribution.map((bin) => ({ key: bin.key, label: bin.label.replace(":00", ""), fullLabel: bin.label, count: bin.count }))}
              series={[{ key: "count", label: "Time-ins", color: "#6366f1" }]}
              labelEvery={2}
              marker={medianIndex > 0 ? { index: medianIndex + 0.5, label: "median", color: "#10b981" } : null}
              renderTooltip={(bin) => <><p className="font-semibold">{bin.fullLabel}{bin.key !== "early" && bin.key !== "late" ? " – +15 min" : ""}</p><p>{bin.count.toLocaleString()} time-ins</p></>}
            />
          ) : <EmptyNote dark={dark}>No time-ins recorded in this period.</EmptyNote>}
          <div className={`mt-4 border-t pt-4 ${dark ? "border-slate-700" : "border-slate-100"}`}>
            <p className={`mb-2 text-xs font-semibold uppercase tracking-wider ${muted}`}>By weekday</p>
            {data.weekdayPattern.length ? (
              <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${data.weekdayPattern.length}, minmax(0, 1fr))` }}>
                {data.weekdayPattern.map((row) => (
                  <div key={row.day} className={`rounded-xl border p-2 text-center ${dark ? "border-slate-700" : "border-slate-100"}`}>
                    <p className={`text-xs font-semibold ${muted}`}>{row.label}</p>
                    <p className={`text-sm font-bold ${row.attendanceRate !== null && row.attendanceRate < 90 ? "text-red-500" : strong}`}>{pct(row.attendanceRate)}</p>
                    <p className="text-[11px] text-amber-500">{pct(row.present ? (row.late / row.present) * 100 : null)} late</p>
                  </div>
                ))}
              </div>
            ) : <EmptyNote dark={dark}>Not enough data yet.</EmptyNote>}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <Card dark={dark}>
          <CardHeader dark={dark} icon={<Users className="h-4 w-4" />} title="Workforce composition" subtitle={`${workforce.total} employees`} />
          <div className="flex items-center gap-4">
            <Donut dark={dark} segments={categorySegments} centerValue={workforce.total} centerLabel="employees" size={112} thickness={14} />
            <ul className="flex-1 space-y-1.5 text-xs">
              {categorySegments.map((segment) => (
                <li key={segment.key} className="flex items-center justify-between gap-2">
                  <span className={`inline-flex items-center gap-2 ${dark ? "text-slate-300" : "text-slate-600"}`}><span className="h-2.5 w-2.5 rounded-full" style={{ background: segment.color }} />{segment.label}</span>
                  <span className={`font-semibold ${strong}`}>{segment.value}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className={`mb-2 mt-4 text-xs font-semibold uppercase tracking-wider ${muted}`}>Salary grade (Regular &amp; COS)</p>
          <div className="space-y-1.5">
            {workforce.salaryBands.map((band) => (
              <div key={band.key} className="flex items-center gap-2 text-xs">
                <span className={`w-16 shrink-0 ${muted}`}>{band.label}</span>
                <div className={`h-2 flex-1 overflow-hidden rounded-full ${dark ? "bg-slate-800" : "bg-slate-100"}`}>
                  <div className="h-full rounded-full" style={{ width: `${(band.count / maxBand) * 100}%`, background: band.key === "unassigned" ? COLORS.unassigned : COLORS.regular }} />
                </div>
                <span className={`w-6 text-right font-semibold ${strong}`}>{band.count}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-1.5">
            {Object.entries(workforce.arrangements).map(([key, count]) => (
              <span key={key} className={`rounded-full border px-2 py-0.5 text-[11px] ${dark ? "border-slate-700 text-slate-300" : "border-slate-200 text-slate-600"}`}>
                {ARRANGEMENT_LABELS[key] || key} schedule · <span className="font-semibold">{count}</span>
              </span>
            ))}
          </div>
        </Card>

        <Card dark={dark}>
          <CardHeader
            dark={dark}
            icon={<CalendarClock className="h-4 w-4" />}
            title="Leave"
            subtitle={`${leave.days} leave days in period${leave.withoutPayDays ? ` · ${leave.withoutPayDays} without pay` : ""}`}
            action={leave.pending > 0 ? <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${dark ? "bg-amber-500/15 text-amber-300" : "bg-amber-100 text-amber-700"}`}>{leave.pending} pending</span> : null}
          />
          <div className="space-y-1.5">
            {leave.byType.map((row) => (
              <div key={row.type} className="flex items-center gap-2 text-xs">
                <span className={`w-20 shrink-0 ${muted}`}>{LEAVE_LABELS[row.type] || row.type}</span>
                <div className={`h-2 flex-1 overflow-hidden rounded-full ${dark ? "bg-slate-800" : "bg-slate-100"}`}>
                  <div className="h-full rounded-full" style={{ width: `${(row.days / maxLeave) * 100}%`, background: COLORS.onLeave }} />
                </div>
                <span className={`w-8 text-right font-semibold ${strong}`}>{row.days}</span>
              </div>
            ))}
          </div>
          <p className={`mb-1 mt-4 text-xs font-semibold uppercase tracking-wider ${muted}`}>Upcoming · next 14 days ({leave.upcomingCount})</p>
          {leave.upcoming.length ? (
            <ul className={`divide-y ${dark ? "divide-slate-700" : "divide-slate-100"}`}>
              {leave.upcoming.map((row, index) => (
                <PersonRow
                  key={row.id ?? index}
                  dark={dark}
                  name={row.name}
                  department={row.department}
                  right={<><p className="font-semibold text-sky-500">{LEAVE_LABELS[row.leaveType] || "Leave"}</p><p className={muted}>{formatDate(row.startDate)}{row.endDate !== row.startDate ? ` – ${formatDate(row.endDate)}` : ""}</p></>}
                />
              ))}
            </ul>
          ) : <EmptyNote dark={dark}>No approved leave in the next two weeks.</EmptyNote>}
        </Card>

        <Card dark={dark} className="lg:col-span-2 xl:col-span-1">
          <CardHeader
            dark={dark}
            icon={<CircleAlert className="h-4 w-4" />}
            title="Attendance watchlist"
            subtitle={`${kpis.perfectAttendance} with perfect attendance this period`}
          />
          <Segmented
            dark={dark}
            fill
            ariaLabel="Watchlist"
            value={watchTab}
            onChange={setWatchTab}
            options={[{ value: "late", label: `Often late (${watchlist.frequentLate.length})` }, { value: "absent", label: `Absences (${watchlist.frequentAbsent.length})` }]}
          />
          {(watchTab === "late" ? watchlist.frequentLate : watchlist.frequentAbsent).length ? (
            <ul className={`mt-2 divide-y ${dark ? "divide-slate-700" : "divide-slate-100"}`}>
              {watchTab === "late"
                ? watchlist.frequentLate.map((row) => (
                  <PersonRow key={row.id} dark={dark} name={row.name} department={row.department} right={<><p className="font-semibold text-amber-500">{row.late}× late</p><p className={muted}>avg {row.averageLateMinutes} min</p></>} />
                ))
                : watchlist.frequentAbsent.map((row) => (
                  <PersonRow key={row.id} dark={dark} name={row.name} department={row.department} right={<><p className="font-semibold text-red-500">{row.absent} of {row.expected} days</p><p className={muted}>{pct(row.attendanceRate)} attendance</p></>} />
                ))}
            </ul>
          ) : <div className="mt-2"><EmptyNote dark={dark}>Nobody has two or more {watchTab === "late" ? "late arrivals" : "unexcused absences"} in this period.</EmptyNote></div>}
          <p className={`mt-3 text-[11px] ${muted}`}>For follow-up only — check the DTR and approved leave before acting.</p>
        </Card>
      </div>

      {payroll && (
        <Card dark={dark}>
          <CardHeader
            dark={dark}
            icon={<Wallet className="h-4 w-4" />}
            title="Payroll"
            subtitle={`Last six months by pay period · latest ${monthLabel(payroll.latestMonth)}${payroll.pendingRecords ? ` · ${payroll.pendingRecords} payslips pending release` : ""}`}
            action={<Legend dark={dark} items={[{ label: "Net pay", color: COLORS.net }, { label: "Deductions", color: COLORS.deductions }]} />}
          />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <StackedColumns
              dark={dark}
              height={210}
              data={payroll.monthly.map((row) => ({ key: row.month, label: monthLabel(row.month), ...row }))}
              series={[{ key: "net", label: "Net pay", color: COLORS.net }, { key: "deductions", label: "Deductions", color: COLORS.deductions }]}
              formatAxis={compactPeso}
              renderTooltip={(row) => (
                <>
                  <p className="mb-1 font-semibold">{monthLabel(row.month)} · {row.records} payslips</p>
                  <p className="flex justify-between gap-3"><span>Gross</span><span className="font-semibold">{peso(row.gross)}</span></p>
                  <p className="flex justify-between gap-3"><span>Deductions</span><span className="font-semibold">{peso(row.deductions)}</span></p>
                  <p className="flex justify-between gap-3"><span>Net</span><span className="font-semibold">{peso(row.net)}</span></p>
                  <p className="flex justify-between gap-3"><span>Employer share</span><span className="font-semibold">{peso(row.employer)}</span></p>
                </>
              )}
            />
            <div>
              <div className="grid grid-cols-2 gap-2">
                {[["Gross pay", payroll.latest.gross], ["Net pay", payroll.latest.net], ["Employee deductions", payroll.latest.deductions], ["Employer share", payroll.latest.employer]].map(([label, value]) => (
                  <div key={label} className={`rounded-xl border p-3 ${dark ? "border-slate-700" : "border-slate-100"}`}>
                    <p className={`text-[11px] ${muted}`}>{label}</p>
                    <p className={`text-base font-bold ${strong}`}>{peso(value)}</p>
                  </div>
                ))}
              </div>
              <p className={`mb-2 mt-4 text-xs font-semibold uppercase tracking-wider ${muted}`}>{monthLabel(payroll.latestMonth)} deductions</p>
              {(() => {
                const parts = [
                  { label: "GSIS", value: payroll.latest.gsis, color: "#0ea5e9" },
                  { label: "PhilHealth", value: payroll.latest.philhealth, color: "#10b981" },
                  { label: "Pag-IBIG", value: payroll.latest.pagibig, color: "#6366f1" },
                  { label: "SSS", value: payroll.latest.sss, color: "#14b8a6" },
                  { label: "Tax", value: payroll.latest.tax, color: "#f59e0b" },
                  { label: "Other", value: payroll.latest.other, color: "#94a3b8" }
                ].filter((part) => part.value > 0);
                return parts.length ? (
                  <>
                    <SegmentBar dark={dark} height={10} segments={parts} />
                    <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                      {parts.map((part) => (
                        <li key={part.label} className="flex items-center justify-between gap-2">
                          <span className={`inline-flex items-center gap-1.5 ${dark ? "text-slate-300" : "text-slate-600"}`}><span className="h-2 w-2 rounded-full" style={{ background: part.color }} />{part.label}</span>
                          <span className={`font-semibold ${strong}`}>{peso(part.value)}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : <EmptyNote dark={dark}>No deductions recorded this month.</EmptyNote>;
              })()}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
