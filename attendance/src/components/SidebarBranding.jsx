import { Landmark } from "lucide-react";
import { assetUrl, useOrganization } from "../utils/organization";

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
  const organization = useOrganization();
  const logo = assetUrl(organization.logoUrl);

  return (
    <div className="ui-brand flex items-center gap-3 text-left">
      {logo ? (
        <img
          src={logo}
          alt=""
          className="ui-brand-logo h-11 w-11 shrink-0 rounded-full bg-white object-contain p-0.5 shadow-sm"
        />
      ) : (
        <div className={`ui-brand-logo flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-[3px] bg-white shadow-sm ${dark ? colors.dark : colors.light} ${dark ? "bg-slate-800" : ""}`}>
          <Landmark className="h-5 w-5" aria-hidden="true" />
        </div>
      )}
      <div className="min-w-0">
        <h2 className={`ui-brand-title text-[15px] font-bold leading-tight ${dark ? "text-white" : "text-slate-900"}`}>{organization.name}</h2>
        {organization.systemName && (
          <p className={`ui-brand-subtitle mt-0.5 text-[11px] leading-snug ${dark ? "text-slate-400" : "text-slate-600"}`}>{organization.systemName}</p>
        )}
      </div>
    </div>
  );
}
