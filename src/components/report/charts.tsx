"use client"

import { useEffect, useId, useState, type CSSProperties } from "react"
import {
  Activity,
  ArrowUpRight,
  ChartColumn,
  ChartSpline,
  ChartPie,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardHeader,
  CardContent,
  CardTitle,
  CardAction,
} from "@/components/ui/card"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Slider } from "@/components/ui/slider"
import { cn } from "@/lib/utils"
import {
  activity,
  clockLabel,
  dayLabel,
  formatMetric,
  fullTime,
  metricNames,
  number,
  percent,
  ranked,
  type Metric,
} from "@/data/report"
import type { Period } from "@/data/catalog"

function linePath(series: number[], high: number) {
  const dx = 1000 / Math.max(1, series.length - 1)
  const y = (value = 0) => +(100 - (100 * value) / high).toFixed(2)
  let path = "M0 " + y(series[0] ?? 0)
  for (let i = 1; i < series.length; i++) {
    const mid = (i - 0.5) * dx
    path +=
      " C" +
      mid.toFixed(1) +
      " " +
      y(series[i - 1]) +
      " " +
      mid.toFixed(1) +
      " " +
      y(series[i]) +
      " " +
      (i * dx).toFixed(1) +
      " " +
      y(series[i])
  }
  return path
}

export function Sparkline({ values }: { values: number[] }) {
  const id = useId()
  const line = linePath(values, Math.max(1, ...values))
  return (
    <svg
      className="spark"
      viewBox="0 0 1000 105"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".3" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={line + " L1000 105H0Z"} fill={`url(#${id})`} />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function axisCeiling(peak: number) {
  const factor = 10 ** Math.floor(Math.log10(Math.max(1, peak)))
  const interval =
    [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((s) => s * factor >= peak) ??
    10
  return Math.ceil(Math.max(factor * interval, 4) / 4) * 4
}
function axisLabel(n: number) {
  if (n >= 1000000) return +(n / 1000000).toFixed(2) + "M"
  if (n >= 1000) return +(n / 1000).toFixed(2) + "K"
  return String(n)
}

interface ActivityProps {
  period: Period
  metric: Metric
  setMetric: (metric: Metric) => void
  viewPricing?: () => void
}
export function ActivityCard({
  period,
  metric,
  setMetric,
  viewPricing,
}: ActivityProps) {
  const [bars, setBars] = useState(false)
  const choices: Metric[] = viewPricing
    ? ["tools", "commands", "tokens"]
    : ["tokens", "cost", "tools"]
  if (!choices.includes(metric)) choices.unshift(metric)
  return (
    <Card className="activity panel" data-metric={metric}>
      <CardHeader>
        <CardTitle>
          <h2>
            <Activity />
            Activity
          </h2>
        </CardTitle>
        <CardAction>
          <ToggleGroup
            aria-label="Activity metric"
            value={[metric]}
            deselectable={false}
            spacing={0}
            size="sm"
            className="segments"
            onValueChange={(values) => {
              if (values[0]) setMetric(values[0] as Metric)
            }}
          >
            {choices.map((m) => (
              <ToggleGroupItem key={m} value={m}>
                {metricNames[m]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button
            variant="outline"
            size="icon"
            className="chart-type"
            aria-label={bars ? "Show area chart" : "Show bar chart"}
            title={bars ? "Show area chart" : "Show bar chart"}
            onClick={() => setBars(!bars)}
          >
            {bars ? <ChartSpline /> : <ChartColumn />}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        <Timeline
          key={period + metric}
          metric={metric}
          period={period}
          bars={bars}
          viewPricing={viewPricing}
        />
      </CardContent>
    </Card>
  )
}

function Timeline({
  metric,
  period,
  bars,
  viewPricing,
}: Omit<ActivityProps, "setMetric"> & { bars: boolean }) {
  const id = useId()
  const points = activity(period)
  const values = points.map((row) => row[metric])
  const peak = Math.max(...values)
  const high = axisCeiling(peak)
  const best = values.indexOf(peak)
  const [hover, setHover] = useState<number | null>(null)
  const [focus, setFocus] = useState(false)
  const [cursor, setCursor] = useState(best)
  const inspecting = hover !== null || focus
  useEffect(() => {
    if (!inspecting) return
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      setHover(null)
      setFocus(false)
    }
    document.addEventListener("keydown", dismiss)
    return () => document.removeEventListener("keydown", dismiss)
  }, [inspecting])
  const current = hover ?? (focus ? cursor : best)
  const row = points[current] ?? points[best]
  const x = (i: number) =>
    100 *
    (bars ? (i + 0.5) / values.length : i / Math.max(values.length - 1, 1))
  const y = 100 - ((row?.[metric] ?? 0) / high) * 100
  const path = linePath(values, high)
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((v) =>
    Math.round(v * (points.length - 1))
  )
  const hourAt = (i: number) => points[i]?.index ?? 0
  const timeLabel = (i: number) =>
    fullTime(hourAt(i)) +
    ", " +
    formatMetric(metric, values[i] ?? 0) +
    " " +
    metricNames[metric].toLowerCase()
  return (
    <div className="timeline">
      <div
        className="plot"
        onPointerMove={(e) => {
          if (e.pointerType === "touch") return
          const rect = e.currentTarget.getBoundingClientRect()
          const relative = Math.min(
            1,
            Math.max(0, (e.clientX - rect.left) / rect.width)
          )
          setHover(
            bars
              ? Math.min(
                  values.length - 1,
                  Math.floor(relative * values.length)
                )
              : Math.round(relative * (values.length - 1))
          )
        }}
        onPointerLeave={() => setHover(null)}
        onFocus={() => setFocus(true)}
        onBlur={() => {
          setFocus(false)
          setHover(null)
        }}
      >
        {[0, 1, 2, 3, 4].map((tick) => (
          <div key={tick} className="rule" style={{ bottom: tick * 25 + "%" }}>
            <span>
              {metric === "cost" ? "$" : ""}
              {axisLabel((high * tick) / 4)}
            </span>
          </div>
        ))}
        <svg
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
          className="line-graph"
          aria-hidden
        >
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop
                stopColor="currentColor"
                stopOpacity={bars ? ".95" : ".42"}
              />
              <stop
                offset="1"
                stopColor="currentColor"
                stopOpacity={bars ? ".38" : ".015"}
              />
            </linearGradient>
          </defs>
          {bars ? (
            points.map((p, i) => (
              <rect
                key={p.index}
                x={x(i) * 10 - 340 / points.length}
                y={100 - (p[metric] / high) * 100}
                width={680 / points.length}
                height={(p[metric] / high) * 100}
                fill={i === current ? "currentColor" : `url(#${id})`}
              />
            ))
          ) : (
            <>
              <path d={path + " L1000 100 H0Z"} fill={`url(#${id})`} />
              <path
                d={path}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
              />
            </>
          )}
        </svg>
        <div
          className={cn("crosshair", inspecting && "inspecting")}
          style={{ left: x(current) + "%", top: y + "%" }}
        >
          <i />
        </div>
        <div className="axis">
          {ticks.map((t, i) => (
            <span key={i} style={{ left: x(t) + "%" }}>
              {period === "weekend" ? (
                <>
                  {dayLabel(hourAt(t))}
                  <span> </span>
                </>
              ) : null}
              {clockLabel(hourAt(t))}
            </span>
          ))}
        </div>
        <Slider
          aria-label="Explore hourly activity"
          className="chart-slider"
          thumbAlignment={bars ? "edge" : "center"}
          style={
            {
              "--hour-width": bars ? 100 / points.length + "%" : "12px",
            } as CSSProperties
          }
          min={0}
          max={values.length - 1}
          step={1}
          value={[cursor]}
          onValueChange={(v) => {
            setCursor(Array.isArray(v) ? (v[0] ?? best) : v)
            setHover(null)
            setFocus(true)
          }}
          format={timeLabel}
        />
        {inspecting && row && (
          <div
            aria-hidden
            className="readout"
            style={{
              left: `clamp(87px, ${x(current)}% + ${x(current) > 50 ? -103 : 103}px, 100% - 87px)`,
            }}
          >
            <strong>{fullTime(row.index)} ET</strong>
            {(["tools", "commands", "turns", "tokens", "cost"] as const).map(
              (key) => (
                <div key={key} data-highlight={key === metric}>
                  <span>{metricNames[key]}</span>
                  <b>{formatMetric(key, row[key])}</b>
                </div>
              )
            )}
          </div>
        )}
      </div>
      <div className="chart-caption">
        {metric === "cost" && viewPricing ? (
          <Button
            variant="link"
            size="sm"
            className="cost-link"
            onClick={viewPricing}
          >
            Cost breakdown
            <ArrowUpRight data-icon="inline-end" />
          </Button>
        ) : (
          <span>
            <i />
            {metricNames[metric]} per hour
          </span>
        )}
        <span>
          {peak ? (
            <>
              Peak <strong>{formatMetric(metric, peak, true)}</strong> ·{" "}
              {fullTime(hourAt(best))}
            </>
          ) : (
            "No activity"
          )}
        </span>
      </div>
    </div>
  )
}

const mixColors = [
  "Shell",
  "Images",
  "Integrations",
  "Web & browser",
  "File edits",
  "Coordination",
]
export function Mix({
  period,
  openGroup,
}: {
  period: Period
  openGroup: (name: string) => void
}) {
  const [active, setActive] = useState<string | null>(null)
  const all = ranked(period, "tools")
  const total = all.reduce((sum, row) => sum + row.count, 0)
  const groups = mixColors
    .map((name, i) => ({
      name,
      color: "var(--series-" + (i + 1) + ")",
      count: all
        .filter((row) => row.group === name)
        .reduce((sum, row) => sum + row.count, 0),
    }))
    .filter((g) => g.count)
    .sort((a, b) => b.count - a.count)
  const selected = groups.find((g) => g.name === active)
  return (
    <Card className="panel mix">
      <CardHeader>
        <CardTitle>
          <h2>
            <ChartPie />
            Tool mix
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="donut" aria-hidden>
          <svg viewBox="-58 -58 116 116">
            {groups.map(({ color, name, count }, idx) => {
              const offset =
                (groups.slice(0, idx).reduce((sum, g) => sum + g.count, 0) *
                  100) /
                total
              const width = (100 * count) / total
              const gap = Math.min(width * 0.28, 0.65)
              return (
                <circle
                  key={name}
                  r="48"
                  fill="none"
                  stroke={color}
                  strokeWidth={active === name ? 15 : 12}
                  pathLength="100"
                  strokeDasharray={`${width - gap} ${100 - width + gap}`}
                  strokeDashoffset={-offset - gap / 2}
                  opacity={!active || active === name ? 1 : 0.28}
                  transform="rotate(-90)"
                  onMouseEnter={() => setActive(name)}
                  onMouseLeave={() => setActive(null)}
                  onClick={() => openGroup(name)}
                />
              )
            })}
          </svg>
          <div>
            <strong>{number(selected?.count ?? total)}</strong>
            <span>{selected?.name ?? "Tool calls"}</span>
          </div>
        </div>
        <div className="legend">
          {groups.map(({ name, color, count }) => (
            <Button
              key={name}
              variant="ghost"
              className="legend-item"
              aria-label={`View ${name} ${percent(count, total)} of tools, ${number(count)} calls`}
              onMouseEnter={() => setActive(name)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(name)}
              onBlur={() => setActive(null)}
              onClick={() => openGroup(name)}
            >
              <i style={{ background: color }} />
              <span>{name}</span> <b>{percent(count, total)}</b>
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
