import { useEffect, useRef, useState } from "react";

/* Small dependency-free SVG charts for the dashboard analytics. */

function useWidth(initial = 600) {
  const ref = useRef(null);
  const [width, setWidth] = useState(initial);

  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const measure = () => {
      const next = Math.round(node.getBoundingClientRect().width);
      if (next > 0) setWidth((current) => (current === next ? current : next));
    };
    // Re-measure once layout settles (late stylesheets / theme switch) and on resize.
    const frame = requestAnimationFrame(measure);
    const timer = setTimeout(measure, 400);
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(node);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, []);

  return [ref, width];
}

const niceMax = (value) => {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exponent = 10 ** Math.floor(Math.log10(value));
  const fraction = value / exponent;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * exponent;
};

function Tooltip({ dark, x, width, children }) {
  const left = Math.min(Math.max(x, 70), Math.max(70, width - 70));
  return (
    <div
      className={`pointer-events-none absolute top-0 z-10 min-w-[8.5rem] -translate-x-1/2 rounded-lg border px-3 py-2 text-xs shadow-xl ${dark ? "border-slate-600 bg-slate-800 text-slate-100" : "border-slate-200 bg-white text-slate-700"}`}
      style={{ left }}
    >
      {children}
    </div>
  );
}

/**
 * Stacked columns. `series` = [{ key, label, color }]; each datum holds the
 * series values plus `label`. Data with `muted: true` renders as a faint
 * placeholder (e.g. days without uploads).
 */
export function StackedColumns({
  data,
  series,
  height = 220,
  dark = false,
  formatValue = (value) => value.toLocaleString(),
  formatAxis = (value) => value.toLocaleString(),
  labelEvery = 1,
  renderTooltip,
  marker,
  maxValue
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const padding = { top: 12, right: 8, bottom: 26, left: 44 };
  const innerWidth = Math.max(10, width - padding.left - padding.right);
  const innerHeight = height - padding.top - padding.bottom;
  const totals = data.map((datum) => series.reduce((sum, item) => sum + (Number(datum[item.key]) || 0), 0));
  const max = maxValue || niceMax(Math.max(...totals, 0));
  const slot = innerWidth / Math.max(1, data.length);
  const barWidth = Math.max(2, Math.min(42, slot * 0.68));
  const y = (value) => padding.top + innerHeight - (value / max) * innerHeight;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ratio * max);
  const gridColor = dark ? "#334155" : "#e2e8f0";
  const textColor = dark ? "#94a3b8" : "#64748b";

  return (
    <div ref={ref} className="relative w-full min-w-0 overflow-hidden" onMouseLeave={() => setHover(null)}>
      <svg width={width} height={height} role="img" className="block overflow-visible">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={padding.left} x2={width - padding.right} y1={y(tick)} y2={y(tick)} stroke={gridColor} strokeDasharray={tick === 0 ? "0" : "3 4"} />
            <text x={padding.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" fontSize="10" fill={textColor}>{formatAxis(tick)}</text>
          </g>
        ))}
        {data.map((datum, index) => {
          const x = padding.left + index * slot + (slot - barWidth) / 2;
          let cursor = 0;
          const active = hover === index;
          return (
            <g key={datum.key ?? index} onMouseEnter={() => setHover(index)} onFocus={() => setHover(index)} tabIndex={-1}>
              <rect x={padding.left + index * slot} y={padding.top} width={slot} height={innerHeight} fill={active ? (dark ? "rgba(148,163,184,0.12)" : "rgba(15,23,42,0.05)") : "transparent"} />
              {datum.muted ? (
                <rect x={x} y={y(max * 0.04)} width={barWidth} height={Math.max(2, innerHeight * 0.04)} rx="1.5" fill={gridColor} />
              ) : (
                series.map((item) => {
                  const value = Number(datum[item.key]) || 0;
                  if (value <= 0) return null;
                  const top = y(cursor + value);
                  const bottom = y(cursor);
                  cursor += value;
                  return <rect key={item.key} x={x} y={top} width={barWidth} height={Math.max(0.5, bottom - top)} fill={item.color} rx={barWidth > 8 ? 2 : 0.5} />;
                })
              )}
              {index % labelEvery === 0 && (
                <text x={padding.left + index * slot + slot / 2} y={height - 8} textAnchor="middle" fontSize="10" fill={textColor}>{datum.label}</text>
              )}
            </g>
          );
        })}
        {marker && Number.isFinite(marker.index) && (
          <g>
            <line
              x1={padding.left + marker.index * slot}
              x2={padding.left + marker.index * slot}
              y1={padding.top - 4}
              y2={padding.top + innerHeight}
              stroke={marker.color || "#ef4444"}
              strokeDasharray="4 3"
              strokeWidth="1.5"
            />
            <text x={padding.left + marker.index * slot + 4} y={padding.top + 6} fontSize="10" fontWeight="600" fill={marker.color || "#ef4444"}>{marker.label}</text>
          </g>
        )}
      </svg>
      {hover !== null && data[hover] && (
        <Tooltip dark={dark} x={padding.left + hover * slot + slot / 2} width={width}>
          {renderTooltip ? renderTooltip(data[hover]) : (
            <>
              <p className="mb-1 font-semibold">{data[hover].label}</p>
              {series.map((item) => (
                <p key={item.key} className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: item.color }} />{item.label}</span>
                  <span className="font-semibold">{formatValue(Number(data[hover][item.key]) || 0)}</span>
                </p>
              ))}
            </>
          )}
        </Tooltip>
      )}
    </div>
  );
}

/** Donut with a centred figure. `segments` = [{ label, value, color }]. */
export function Donut({ segments, size = 148, thickness = 18, dark = false, centerValue, centerLabel }) {
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = segments.reduce((sum, segment) => sum + (Number(segment.value) || 0), 0);
  let offset = 0;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={dark ? "#334155" : "#e2e8f0"} strokeWidth={thickness} />
        {total > 0 && segments.map((segment) => {
          const value = Number(segment.value) || 0;
          if (value <= 0) return null;
          const length = (value / total) * circumference;
          const node = (
            <circle
              key={segment.label}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={segment.color}
              strokeWidth={thickness}
              strokeDasharray={`${Math.max(0, length - (segments.length > 1 ? 1.5 : 0))} ${circumference}`}
              strokeDashoffset={-offset}
            >
              <title>{`${segment.label}: ${value.toLocaleString()}`}</title>
            </circle>
          );
          offset += length;
          return node;
        })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <div>
          <p className={`text-xl font-bold leading-none ${dark ? "text-white" : "text-slate-900"}`}>{centerValue}</p>
          {centerLabel && <p className={`mt-1 text-[11px] ${dark ? "text-slate-400" : "text-slate-500"}`}>{centerLabel}</p>}
        </div>
      </div>
    </div>
  );
}

/** Tiny trend line for KPI cards. */
export function Sparkline({ values, color = "#10b981", width = 96, height = 30 }) {
  const points = values.map((value, index) => ({ index, value })).filter((point) => Number.isFinite(point.value));
  if (points.length < 2) return <svg width={width} height={height} aria-hidden="true" />;
  const min = Math.min(...points.map((point) => point.value));
  const max = Math.max(...points.map((point) => point.value));
  const span = max - min || 1;
  const step = width / Math.max(1, values.length - 1);
  const coords = points.map((point) => [point.index * step, height - 3 - ((point.value - min) / span) * (height - 6)]);
  const line = coords.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${coords.at(-1)[0].toFixed(1)},${height} L${coords[0][0].toFixed(1)},${height} Z`;

  return (
    <svg width={width} height={height} aria-hidden="true" className="overflow-visible">
      <path d={area} fill={color} opacity="0.12" />
      <path d={line} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={coords.at(-1)[0]} cy={coords.at(-1)[1]} r="2.5" fill={color} />
    </svg>
  );
}

/** Horizontal proportion bar made of coloured segments. */
export function SegmentBar({ segments, dark = false, height = 8 }) {
  const total = segments.reduce((sum, segment) => sum + (Number(segment.value) || 0), 0);
  return (
    <div className={`flex w-full overflow-hidden rounded-full ${dark ? "bg-slate-700" : "bg-slate-200"}`} style={{ height }}>
      {total > 0 && segments.map((segment) => (
        <div
          key={segment.label}
          title={`${segment.label}: ${Number(segment.value || 0).toLocaleString()}`}
          style={{ width: `${(Number(segment.value) / total) * 100}%`, background: segment.color }}
        />
      ))}
    </div>
  );
}
