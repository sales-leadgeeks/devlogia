"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { axisTicks, labelIndexes } from "@/lib/charts";

export type TimePoint = {
  /** "2026-12-26" */
  readonly day: string;
  readonly value: number;
};

type TimeChartProps = {
  readonly title: string;
  /** What is counted, in the singular: "view". */
  readonly unit: string;
  readonly points: readonly TimePoint[];
};

const HEIGHT = 240;
const MARGIN = { top: 12, right: 12, bottom: 28, left: 52 };
const LABEL_WIDTH = 84;

const number = new Intl.NumberFormat("en");
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const shortDay = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const longDay = new Intl.DateTimeFormat("en", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const count = (value: number, unit: string) => `${number.format(value)} ${unit}${value === 1 ? "" : "s"}`;
const date = (day: string) => new Date(`${day}T00:00:00Z`);

/**
 * One value over time. The pointer or the arrow keys pick a day, and the table below has every
 * number for those who cannot or do not want to use the picture.
 */
export function TimeChart({ title, unit, points }: TimeChartProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, entry.contentRect.width)));
    observer.observe(frameRef.current!);
    return () => observer.disconnect();
  }, []);

  const ticks = axisTicks(Math.max(...points.map(({ value }) => value), 0));
  const top = ticks[ticks.length - 1];
  const [plotWidth, plotHeight] = [width - MARGIN.left - MARGIN.right, HEIGHT - MARGIN.top - MARGIN.bottom];
  const x = (index: number) => MARGIN.left + (points.length > 1 ? (index / (points.length - 1)) * plotWidth : plotWidth / 2);
  const y = (value: number) => MARGIN.top + plotHeight - (value / top) * plotHeight;
  const line = points.map(({ value }, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join("");
  const total = points.reduce((sum, { value }) => sum + value, 0);
  const shown = active === null ? null : points[active];
  const last = points.length - 1;

  function handlePointer(event: PointerEvent<SVGSVGElement>) {
    const position = event.clientX - event.currentTarget.getBoundingClientRect().left - MARGIN.left;
    setActive(Math.min(last, Math.max(0, Math.round((position / plotWidth) * last))));
  }

  function handleKey(event: KeyboardEvent<SVGSVGElement>) {
    const next = { ArrowLeft: (active ?? points.length) - 1, ArrowRight: (active ?? -1) + 1, Home: 0, End: last }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      setActive(Math.min(last, Math.max(0, next)));
    } else if (event.key === "Escape") {
      setActive(null);
    }
  }

  return (
    <figure className="space-y-3">
      <figcaption className="text-sm font-semibold">{title}</figcaption>
      <div ref={frameRef} className="relative">
        <svg
          width="100%"
          height={HEIGHT}
          role="img"
          tabIndex={0}
          aria-label={`${title}: ${count(total, unit)} in ${points.length} days. Use the arrow keys to read single days.`}
          className="touch-pan-y rounded-md"
          onPointerMove={handlePointer}
          onPointerLeave={() => setActive(null)}
          onKeyDown={handleKey}
          onBlur={() => setActive(null)}
        >
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} className="stroke-border" />
              <text x={MARGIN.left - 10} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-xs tabular-nums">
                {top >= 10_000 ? compact.format(tick) : number.format(tick)}
              </text>
            </g>
          ))}
          {labelIndexes(points.length, Math.floor(plotWidth / LABEL_WIDTH)).map((index) => (
            <text
              key={points[index].day}
              x={x(index)}
              y={HEIGHT - 8}
              textAnchor={index === last ? "end" : index === 0 ? "start" : "middle"}
              className="fill-muted-foreground text-xs"
            >
              {shortDay.format(date(points[index].day))}
            </text>
          ))}
          <path d={`${line}L${x(last)},${y(0)}L${x(0)},${y(0)}Z`} className="fill-chart-1/10" />
          <path d={line} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="fill-none stroke-chart-1" />
          {shown ? (
            <g>
              <line x1={x(active!)} x2={x(active!)} y1={MARGIN.top} y2={y(0)} className="stroke-muted-foreground" />
              <circle cx={x(active!)} cy={y(shown.value)} r={5} strokeWidth={2} className="fill-chart-1 stroke-card" />
            </g>
          ) : null}
        </svg>
        {shown ? (
          <div
            role="status"
            style={{ left: Math.min(Math.max(x(active!), 90), width - 90) }}
            className="pointer-events-none absolute top-0 w-max max-w-44 -translate-x-1/2 rounded-md border border-border bg-card px-3 py-1.5 text-xs shadow-md"
          >
            <span className="block text-sm font-semibold">
              {count(shown.value, unit)}
            </span>
            <span className="text-muted-foreground">{longDay.format(date(shown.day))}</span>
          </div>
        ) : null}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-xs text-muted-foreground">Show as a table</summary>
        <div tabIndex={0} role="region" aria-label={`${title}, as a table`} className="mt-2 max-h-64 overflow-y-auto rounded-md border border-border">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  Day
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {unit.charAt(0).toUpperCase() + unit.slice(1)}s
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {[...points].reverse().map(({ day, value }) => (
                <tr key={day}>
                  <th scope="row" className="px-3 py-1.5 font-normal">
                    {longDay.format(date(day))}
                  </th>
                  <td className="px-3 py-1.5 text-right tabular-nums">{number.format(value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
