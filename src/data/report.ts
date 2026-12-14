import snapshot from "./weekend.json" with { type: "json" }
import {
  dates,
  days,
  describe,
  sections,
  type Directory,
  type Period,
  type Section,
} from "./catalog"
import { dollars, money } from "./pricing"
import type { Report, Summary, Hour } from "../../scripts/schema"

export type { Summary, Hour }
export const data: Report = snapshot
export const generatedAt = new Date(data.generatedAt)
export function formatGeneratedAt(date: Date) {
  const timeZone = "America/New_York"
  const day = date.toLocaleDateString("en-US", {
    timeZone,
    dateStyle: "medium",
  })
  const time = date.toLocaleTimeString("en-US", {
    timeZone,
    hour12: true,
    timeZoneName: "short",
  })
  return `${day} · ${time}`
}
export const generatedLabel = formatGeneratedAt(generatedAt)
export const directories = ["commands", "tools"] as const
export interface Filters {
  view?: Section
  day?: Period
  entry?: string
  group?: string
}
export function validateFilters(search: Record<string, unknown>): Filters {
  const result: Filters = {}
  const { view, day, entry, group } = search
  if (
    typeof view === "string" &&
    Object.hasOwn(sections, view) &&
    view !== "overview"
  )
    result.view = view as Section
  if (typeof day === "string" && Object.hasOwn(dates, day) && day !== "weekend")
    result.day = day as Period
  if (typeof entry === "string" && resolveEntry(entry, result.day ?? "weekend"))
    result.entry = entry
  const directory = directories.find((key) => key === result.view)
  if (
    directory &&
    typeof group === "string" &&
    ranked(result.day ?? "weekend", directory).some(
      (row) => row.group === group
    )
  )
    result.group = group
  return result
}

export const number = (value: number) => value.toLocaleString("en-US")
export const compact = (value: number) =>
  value >= 1e9
    ? (value / 1e9).toFixed(2) + "B"
    : value >= 1e6
      ? (value / 1e6).toFixed(2) + "M"
      : value >= 1e5
        ? Math.round(value / 1000) + "K"
        : number(value)
export const percent = (value: number, total: number) => {
  const n = total ? (100 * value) / total : 0
  return n > 0 && n < 0.1 ? "<0.1%" : n.toFixed(1).replace(/\.0$/, "") + "%"
}
export function duration(ms: number) {
  if (!ms) return "—"
  if (ms < 1000) return number(ms) + " ms"
  if (ms < 60000) return (ms / 1000).toFixed(1) + "s"
  const seconds = Math.round(ms / 1000)
  return Math.floor(seconds / 60) + "m " + (seconds % 60) + "s"
}

export const label = (name: string) => (name === "other" ? "Other" : name)

export function ranked(period: Period, kind: Directory) {
  return Object.entries(data[period][kind])
    .map(([name, stats]) => ({
      ...stats,
      name,
      kind,
      id: kind + "." + name,
      ...describe(kind, name),
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "en"))
}

export type Entry = ReturnType<typeof ranked>[number]

export function resolveEntry(id: string | undefined, period: Period) {
  if (!id || id.length > 90) return
  const kind = directories.find((dir) => id.startsWith(dir + "."))
  if (kind) return ranked(period, kind).find((row) => row.id === id)
}

export const total = (group: Summary, kind: Directory) =>
  Object.values(group[kind]).reduce((sum, row) => sum + row.count, 0)
export function activity(period: Period) {
  const hours = data.hours.map((values, index) => ({
    ...values,
    index,
    cost: dollars(values.costNanoUsd),
  }))
  const hasData = (h: Hour) => h.turns + h.commands + h.tools + h.tokens > 0
  const start =
    period === "weekend" ? 0 : days.findIndex((d) => d === period) * 24
  const end = period === "weekend" ? hours.length : start + 24
  const first = Math.max(start, hours.findIndex(hasData))
  const last = Math.min(
    end,
    hours.length - [...hours].reverse().findIndex(hasData)
  )
  return last - first >= 5 ? hours.slice(first, last) : hours.slice(start, end)
}
export const metricNames = {
  turns: "Turns",
  tools: "Tool calls",
  commands: "Commands",
  tokens: "Tokens",
  cost: "Est. cost",
}
export type Metric = keyof typeof metricNames
export const formatMetric = (metric: Metric, value: number, short = false) =>
  metric === "cost" ? money(value) : short ? compact(value) : number(value)

export const clockLabel = (hour: number) =>
  (hour % 12 || 12) + (hour % 24 < 12 ? " AM" : " PM")
export const dayLabel = (hour: number) =>
  ["Fri", "Sat", "Sun", "Mon"][Math.floor(hour / 24)]
export const fullTime = (hour: number) =>
  dayLabel(hour) + " · " + clockLabel(hour)
