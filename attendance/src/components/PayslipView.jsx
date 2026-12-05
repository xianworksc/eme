import { Globe, Mail, Phone, Printer } from "lucide-react";
import { assetUrl, useOrganization, usePayslipSettings } from "../utils/organization";
import { buildPayslipDocument, formatMoney, formatPayslipAmount, printPayslip } from "../utils/payroll";
import { deductionTypesOf } from "../utils/deductionTypes";

const cell = "border border-slate-700 px-2 py-[3px] align-top";

/**
 * The printable payslip for one month, in the layout of the official
 * payslip: organization header and logos (from admin settings), employee
 * details, compensations and deductions, totals, the net pay of the First and
 * Second Half, and signatures (certifying officer from admin settings).
 *
 * Pass the month's semi-monthly payslips in `payslips` (one or both halves),
 * or a single `payslip`. The document is always printed on white paper, so it
 * keeps a light look in dark mode too.
 */
export default function PayslipView({ payslip, payslips, employee, isDarkMode, showPrint = true }) {
  const organization = useOrganization();
  const settings = usePayslipSettings();
  const list = payslips?.length ? payslips : payslip ? [payslip] : [];
  if (!list.length) return null;

  const doc = buildPayslipDocument(list, { deductionTypes: deductionTypesOf(settings) });
  const first = doc.records[0];
  const name = String(employee?.CompleteName || first.employeeName || "").toUpperCase();
  const employeeNo = employee?.employeeBiometricId || first.employeeBiometricId || "";
  const position = employee?.position || first.position || "";
  const logo = assetUrl(organization.logoUrl);
  const secondLogo = assetUrl(organization.secondaryLogoUrl);
  const signature = assetUrl(settings.signatureUrl);
  const contacts = [
    organization.email && { icon: Mail, text: organization.email },
    organization.website && { icon: Globe, text: organization.website },
    organization.phone && { icon: Phone, text: organization.phone }
  ].filter(Boolean);

  // Compensations fill the top of the left column; the net pay of each half
  // sits at the bottom of it, beside the last deduction lines.
  const netRows = [
    { label: "First Half", value: doc.firstHalf, pending: doc.pendingHalf === "first" },
    { label: "Second Half", value: doc.secondHalf, pending: doc.pendingHalf === "second" },
    { label: "Total Net Pay", value: doc.totalNet, strong: true }
  ];
  const rowCount = Math.max(doc.deductions.length, doc.compensations.length + netRows.length + 1);
  const leftColumn = Array.from({ length: rowCount }, (_, index) => {
    if (index < doc.compensations.length) return { type: "comp", ...doc.compensations[index] };
    const netIndex = index - (rowCount - netRows.length);
    if (netIndex >= 0) return { type: "net", ...netRows[netIndex] };
    return { type: "blank" };
  });

  return (
    <div className="min-w-0">
      {showPrint && (
        <div className="payslip-no-print mb-3 flex flex-wrap items-center justify-end gap-2">
          {doc.hasDraft && (
            <span className={`mr-auto rounded-full px-2.5 py-1 text-xs font-medium ${isDarkMode ? "bg-amber-500/15 text-amber-200" : "bg-amber-100 text-amber-800"}`}>
              Draft · not yet visible to the employee
            </span>
          )}
          <button
            type="button"
            onClick={printPayslip}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium ${isDarkMode ? "border-slate-600 text-slate-200 hover:bg-slate-800" : "border-slate-300 text-slate-700 hover:bg-slate-100"}`}
          >
            <Printer className="h-4 w-4" />
            Print payslip
          </button>
        </div>
      )}

      <article
        className={`payslip-document mx-auto w-full max-w-[52rem] overflow-x-auto bg-white p-5 text-[12px] leading-snug text-slate-900 sm:p-8 ${isDarkMode ? "rounded-lg ring-1 ring-slate-600" : "rounded-lg border border-slate-300 shadow-sm"}`}
        aria-label={`Payslip for ${doc.periodLabel}`}
      >
        <div className="min-w-[36rem]">
          {/* Header */}
          <header className="grid grid-cols-[5rem_1fr_5rem] items-center gap-3 border-b-2 border-slate-800 pb-3">
            <div className="flex h-20 w-20 items-center justify-center">
              {logo && <img src={logo} alt={`${organization.name} logo`} className="max-h-20 max-w-20 object-contain" />}
            </div>
            <div className="text-center">
              <p className="text-lg font-bold uppercase tracking-wide" style={{ fontFamily: "Georgia, 'Times New Roman', serif" }}>{organization.name}</p>
              {organization.address && <p className="text-[12px]">{organization.address}</p>}
              {contacts.length > 0 && (
                <p className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-0.5 text-[11px]">
                  {contacts.map((contact) => {
                    const ContactIcon = contact.icon;
                    return (
                      <span key={contact.text} className="inline-flex items-center gap-1">
                        <ContactIcon className="h-3 w-3" aria-hidden="true" />
                        {contact.text}
                      </span>
                    );
                  })}
                </p>
              )}
            </div>
            <div className="flex h-20 w-20 items-center justify-center">
              {secondLogo && <img src={secondLogo} alt="" className="max-h-20 max-w-20 object-contain" />}
            </div>
          </header>

          <div className="py-3 text-center">
            <h2 className="payslip-title text-xl font-bold tracking-wide text-blue-700">{settings.title || "PAY SLIP"}</h2>
            <p className="text-[13px] font-semibold">{doc.periodLabel}</p>
          </div>

          {/* Employee */}
          <div className="mb-2 grid grid-cols-2 gap-x-6 gap-y-0.5 text-[12px]">
            <p><span className="inline-block w-24">Name</span>: <strong>{name}</strong></p>
            <p><span className="inline-block w-16">Position</span>: <strong>{position ? position.toUpperCase() : "-"}</strong></p>
            <p><span className="inline-block w-24">Employee No.</span>: <strong>{employeeNo || "-"}</strong></p>
          </div>

          {/* Compensations and deductions */}
          <table className="w-full border-collapse text-[12px]">
            <colgroup>
              <col className="w-[30%]" />
              <col className="w-[16%]" />
              <col className="w-[38%]" />
              <col className="w-[16%]" />
            </colgroup>
            <thead>
              <tr className="payslip-shade bg-slate-200">
                <th colSpan={2} className={`${cell} text-center font-bold`}>COMPENSATIONS</th>
                <th colSpan={2} className={`${cell} text-center font-bold`}>DEDUCTIONS</th>
              </tr>
            </thead>
            <tbody>
              {leftColumn.map((left, index) => {
                const right = doc.deductions[index];
                return (
                  <tr key={index}>
                    {left.type === "comp" && (
                      <>
                        <td className={`${cell} border-y-0`}>{left.label}</td>
                        <td className={`${cell} border-y-0 text-right tabular-nums`}>{formatPayslipAmount(left.amount)}</td>
                      </>
                    )}
                    {left.type === "net" && (
                      <>
                        <td className={`${cell} ${left.strong ? "font-bold" : ""}`}>{left.label}</td>
                        <td className={`${cell} text-right tabular-nums ${left.strong ? "font-bold" : ""}`}>
                          {left.pending ? <span className="italic text-slate-500">Pending</span> : left.value === null ? "-" : formatPayslipAmount(left.value)}
                        </td>
                      </>
                    )}
                    {left.type === "blank" && (
                      <>
                        <td className={`${cell} border-y-0`}>&nbsp;</td>
                        <td className={`${cell} border-y-0`} />
                      </>
                    )}
                    {right ? (
                      right.heading ? (
                        <>
                          <td className={`${cell} border-y-0 font-semibold`}>{right.label}</td>
                          <td className={`${cell} border-y-0`} />
                        </>
                      ) : (
                        <>
                          <td className={`${cell} border-y-0 ${right.indent ? "pl-6" : ""}`}>{right.label}</td>
                          <td className={`${cell} border-y-0 text-right tabular-nums`}>{formatPayslipAmount(right.amount)}</td>
                        </>
                      )
                    ) : (
                      <>
                        <td className={`${cell} border-y-0`}>&nbsp;</td>
                        <td className={`${cell} border-y-0`} />
                      </>
                    )}
                  </tr>
                );
              })}
              <tr className="payslip-shade bg-slate-100 font-bold">
                <td className={cell}>GROSS AMOUNT EARNED</td>
                <td className={`${cell} text-right tabular-nums`}>{formatPayslipAmount(doc.grossEarned)}</td>
                <td className={cell}>TOTAL DEDUCTIONS</td>
                <td className={`${cell} text-right tabular-nums`}>{formatPayslipAmount(doc.totalDeductions)}</td>
              </tr>
            </tbody>
          </table>

          {/* Loans on record that could not be deducted this month */}
          {doc.undeducted.length > 0 && (
            <table className="mt-3 w-full border-collapse text-[11px]">
              <thead>
                <tr className="payslip-shade bg-slate-100">
                  <th colSpan={3} className={`${cell} text-left font-bold`}>
                    UNDEDUCTED OBLIGATIONS <span className="font-normal">(not deducted from this payslip; pay the lender directly)</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {doc.undeducted.map((item, index) => (
                  <tr key={`${item.label}-${index}`}>
                    <td className={cell}>{item.label}{item.reference ? ` · ${item.reference}` : ""}{doc.records.length > 1 ? ` (${item.period})` : ""}</td>
                    <td className={`${cell} text-slate-600`}>{item.reason}</td>
                    <td className={`${cell} w-[16%] text-right tabular-nums`}>{formatPayslipAmount(item.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/* Signatures */}
          <div className="mt-6 grid grid-cols-2 gap-8 text-[12px]">
            <div>
              <p>Employee&apos;s Signature :</p>
              <div className="mx-auto mt-2 h-16 w-60 max-w-full border-b border-slate-800" />
              <p className="mt-1 text-center font-bold">{name}</p>
            </div>
            <div>
              <p>{settings.certifiedByLabel || "Certified correct"} :</p>
              <div className="mx-auto mt-2 flex h-16 w-60 max-w-full items-end justify-center border-b border-slate-800">
                {signature && (
                  <img src={signature} alt="" className="max-h-16 max-w-[11rem] translate-y-2 object-contain" />
                )}
              </div>
              <p className="mt-1 text-center font-bold uppercase">{settings.certifiedByName || "\u00a0"}</p>
              {settings.certifiedByPosition && <p className="text-center">{settings.certifiedByPosition}</p>}
            </div>
          </div>

          {(doc.pendingHalf || doc.remarks.length > 0 || doc.employerShare > 0) && (
            <div className="mt-6 space-y-0.5 border-t border-slate-300 pt-2 text-[10.5px] text-slate-600">
              {doc.pendingHalf && <p>The {doc.pendingHalf} half of this month has not been released yet; totals cover the released pay period only.</p>}
              {doc.remarks.map((remark, index) => <p key={index}>Remarks: {remark}</p>)}
              {doc.employerShare > 0 && <p>Government (employer) share remitted for you: {formatMoney(doc.employerShare)}.</p>}
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
