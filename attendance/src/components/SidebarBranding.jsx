import { Landmark } from "lucide-react";

const ACCENTS = {
  green: {
    light: "border-green-700 text-green-700",
    dark: "border-green-300 text-green-300"
  },
  emerald: {
    light: "border-emerald-600 text-emerald-600",
    dark: "border-emerald-300 text-emerald-300"
  },
  blue: {
    light: "border-blue-700 text-blue-700",
    dark: "border-blue-300 text-blue-300"
  }
};

export default function SidebarBranding({ dark = false, accent = "green" }) {
  const colors = ACCENTS[accent] || ACCENTS.green;

  return (
    <div className="ui-brand text-center">
      <div className={`ui-brand-logo mx-auto flex h-16 w-16 items-center justify-center rounded-full border-4 bg-white shadow-sm ${dark ? colors.dark : colors.light} ${dark ? "bg-slate-800" : ""}`}>
        <Landmark className="h-8 w-8" aria-hidden="true" />
      </div>
      <h2 className={`ui-brand-title mt-3 text-lg font-bold ${dark ? "text-white" : "text-slate-900"}`}>Municipality of Bongabong</h2>
      <p className={`ui-brand-subtitle mt-1 text-xs italic ${dark ? "text-slate-400" : "text-slate-600"}`}>Attendance and Payroll Management System</p>
    </div>
  );
}
