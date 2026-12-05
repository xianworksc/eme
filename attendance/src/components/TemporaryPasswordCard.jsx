import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { copyToClipboard } from "../utils/employeeAccounts";

/**
 * Shows a login + temporary password exactly once, with copy buttons, so
 * admin/HR can hand it to the employee.
 */
export default function TemporaryPasswordCard({ email, password, isDarkMode }) {
  const [copied, setCopied] = useState("");

  const copy = async (key, text) => {
    if (await copyToClipboard(text)) {
      setCopied(key);
      window.setTimeout(() => setCopied(""), 1800);
    }
  };

  const box = isDarkMode ? "border-slate-600 bg-slate-900" : "border-slate-200 bg-slate-50";
  const muted = isDarkMode ? "text-slate-400" : "text-slate-500";
  const button = `inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-700" : "border-slate-300 text-slate-700 hover:bg-white"}`;

  const row = (key, label, value, mono) => (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className={`text-xs ${muted}`}>{label}</p>
        <p className={`truncate ${mono ? "font-mono text-base tracking-wider" : "text-sm font-medium"}`} data-testid={`temp-${key}`}>{value}</p>
      </div>
      <button type="button" className={button} onClick={() => copy(key, value)} aria-label={`Copy ${label.toLowerCase()}`}>
        {copied === key ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
        {copied === key ? "Copied" : "Copy"}
      </button>
    </div>
  );

  return (
    <div className={`rounded-xl border px-4 py-2 ${box}`}>
      <div className={`flex items-center gap-2 border-b pb-2 pt-1 text-sm font-semibold ${isDarkMode ? "border-slate-700" : "border-slate-200"}`}>
        <KeyRound className="h-4 w-4 text-amber-500" />
        Login details
      </div>
      <div className={`divide-y ${isDarkMode ? "divide-slate-700" : "divide-slate-200"}`}>
        {row("email", "Email (username)", email, false)}
        {row("password", "Temporary password", password, true)}
      </div>
      <div className="pb-2 pt-1">
        <button
          type="button"
          className={`${button} w-full justify-center py-1.5`}
          onClick={() => copy("both", `Email: ${email}\nTemporary password: ${password}`)}
        >
          {copied === "both" ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
          {copied === "both" ? "Copied both" : "Copy both"}
        </button>
      </div>
    </div>
  );
}
