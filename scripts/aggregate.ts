import {
  days,
  toolCatalog,
  type Period,
  type Directory,
} from "../src/data/catalog"
import {
  costNanoUsd,
  emptyCounts,
  longContextThreshold,
  tokenKinds,
} from "../src/data/pricing"
import { analyzeShell } from "./commands"
import {
  assertPublic,
  type Hour,
  type Report,
  type RowStats,
  type Summary,
} from "./schema"

import { start, cutoff, hourMs, hourCount } from "./window"

export const model = "gpt-6.3-astra"

interface Turn {
  session: string
  agent: boolean
  hour: number
}
export interface Item {
  operation?: "read" | "edit" | "write" | "other"
  id: string
  type: string
  server?: string
  kind?: string
  status?: string
  command?: string[]
  exit_code?: number
  changes?: Record<
    string,
    { type: string; content?: string; unified_diff?: string }
  >
}
interface TokenUsage {
  input_tokens: number
  cached_input_tokens: number
  cache_write_input_tokens?: number
  output_tokens: number
  reasoning_output_tokens: number
  total_tokens: number
}
interface UsageUpdate {
  time: number
  session: string
  hour: number
  usage?: TokenUsage
  includesReasoning: boolean
}
export interface RecordLine {
  timestamp: string
  type: string
  payload: {
    id?: string
    type?: string
    turn_id?: string
    root_turn_id?: string
    model?: string
    name?: string
    call_id?: string
    item?: Item
    duration_ms?: number
    time_to_first_token_ms?: number
    info?: {
      total_token_usage?: TokenUsage
      last_token_usage?: TokenUsage
      last_usage_includes_reasoning?: boolean
    }
  }
}

const mcpGroups: Record<string, string> = {
  browse: "browse",
  cua_repl: "computer_use",
  openaiDeveloperDocs: "docs",
  codex_app: "codex_app",
}
const extensions: Record<string, string> = {
  "web.search": "web.search",
  "image_gen.generation": "image_gen",
  "clock.sleep": "sleep",
}
const languageBySuffix: Record<string, keyof Summary["changes"]["languages"]> =
  {
    ts: "TypeScript",
    tsx: "TypeScript",
    mts: "TypeScript",
    js: "JavaScript",
    jsx: "JavaScript",
    mjs: "JavaScript",
    css: "Styles",
    scss: "Styles",
    html: "Markup",
    svg: "Markup",
    md: "Markdown",
    mdx: "Markdown",
    json: "Data",
    toml: "Data",
    yml: "Data",
    yaml: "Data",
    csv: "Data",
    py: "Python",
    swift: "Swift",
    rs: "Rust",
    go: "Go",
    sh: "Shell",
  }
function increment(table: Record<string, number | undefined>, key: string) {
  table[key] = (table[key] ?? 0) + 1
}
function percentile(ordered: number[], p: number) {
  return Math.round(ordered[Math.ceil(ordered.length * p) - 1] ?? 0)
}

class Bucket {
  sessions = new Set<string>()
  private pairCounts = new Map<string, Record<string, number>>()
  durations: number[] = []
  latencies: number[] = []
  rows = new Map<RowStats, { sessions: Set<string>; turns: Set<string> }>()
  data: Summary = {
    sessions: 0,
    turns: 0,
    agentTurns: 0,
    completed: 0,
    interrupted: 0,
    durationMedian: 0,
    durationP90: 0,
    latencyMedian: 0,
    commands: {},
    actions: {},
    pairs: {},
    tools: {},
    tokens: {
      ...emptyCounts(),
      reasoning: 0,
      requests: 0,
      long: emptyCounts(),
    },
    changes: {
      add: 0,
      update: 0,
      delete: 0,
      insertions: 0,
      removals: 0,
      languages: {},
    },
  }
  pairPrograms(programs: Set<string>) {
    if (programs.size < 2) return
    for (const name of programs) {
      const counts = this.pairCounts.get(name) ?? {}
      for (const other of programs) if (name !== other) increment(counts, other)
      this.pairCounts.set(name, counts)
    }
  }
  record(
    kind: Directory,
    name: string,
    session: string,
    turn: string,
    failed?: boolean
  ) {
    const row = (this.data[kind][name] ??= {
      count: 0,
      sessions: 0,
      turns: 0,
      failed: 0,
      measured: 0,
    })
    let usage = this.rows.get(row)
    if (!usage) {
      usage = { sessions: new Set(), turns: new Set() }
      this.rows.set(row, usage)
    }
    usage.sessions.add(session)
    usage.turns.add(turn)
    row.sessions = usage.sessions.size
    row.turns = usage.turns.size
    row.count++
    if (failed !== undefined) row.measured++
    if (failed) row.failed++
  }
  finish() {
    this.durations.sort((a, b) => a - b)
    this.latencies.sort((a, b) => a - b)
    for (const [name, counts] of this.pairCounts) {
      const common = Object.entries(counts)
        .filter(([, n]) => n >= 3)
        .sort(([a, x], [b, y]) => y - x || a.localeCompare(b, "en"))
        .slice(0, 3)
      if (common.length) this.data.pairs[name] = Object.fromEntries(common)
    }
    return {
      ...this.data,
      sessions: this.sessions.size,
      durationMedian: percentile(this.durations, 0.5),
      durationP90: percentile(this.durations, 0.9),
      latencyMedian: percentile(this.latencies, 0.5),
    }
  }
}

function tallyChanges(bucket: Bucket, item: Item) {
  const totals = bucket.data.changes
  for (const [file, change] of Object.entries(item.changes ?? {})) {
    const { type, content, unified_diff: diff } = change
    if (type !== "add" && type !== "delete" && type !== "update") continue
    totals[type]++
    const ext = file.split(".").pop()?.toLowerCase() ?? ""
    const language = Object.hasOwn(languageBySuffix, ext)
      ? (languageBySuffix[ext] ?? "Other")
      : "Other"
    increment(totals.languages, language)
    if (type === "update" && typeof diff === "string") {
      let hunk = false
      for (const line of diff.split("\n")) {
        if (line.startsWith("@@")) hunk = true
        else if (hunk && line.startsWith("+")) totals.insertions++
        else if (hunk && line.startsWith("-")) totals.removals++
      }
    } else if (typeof content === "string" && content.length) {
      totals[type === "delete" ? "removals" : "insertions"] +=
        content.split("\n").length - Number(content.endsWith("\n"))
    }
  }
}

function hourOf(timestamp: string) {
  const time = Date.parse(timestamp)
  return time >= cutoff ? -1 : Math.floor((time - start) / hourMs)
}

export class Aggregator {
  private buckets: Record<Period, Bucket> = {
    weekend: new Bucket(),
    friday: new Bucket(),
    saturday: new Bucket(),
    sunday: new Bucket(),
    monday: new Bucket(),
  }
  private hours: Hour[] = Array.from({ length: hourCount }, () => ({
    commands: 0,
    tools: 0,
    turns: 0,
    tokens: 0,
    costNanoUsd: 0,
  }))
  private turns = new Map<string, Turn>()
  private scopedSessions = new Set<string>()
  private usageUpdates = new Map<string, UsageUpdate>()
  private conflicts = new Set<string>()
  private ids = new Set<string>()
  private context = ""
  private session = ""

  reset() {
    this.context = ""
    this.session = ""
  }
  private group(hour: number) {
    const key = days[Math.floor(hour / 24)]
    if (!key) throw Error("Invalid report hour.")
    return [this.buckets.weekend, this.buckets[key]]
  }
  private first(key: string) {
    if (this.ids.has(key)) return false
    this.ids.add(key)
    return true
  }
  // Index model changes before reading events. A completed item may refer to an earlier turn.
  index({ type, payload: p, timestamp }: RecordLine) {
    if (type === "session_meta") {
      this.session = p.id ?? ""
      return
    }
    if (type !== "turn_context" || !p.turn_id || !this.session) return
    const id = p.turn_id
    const key = this.session + "\0" + id
    if (p.model !== model) {
      this.conflicts.add(key)
      return
    }
    const hour = hourOf(timestamp)
    if (!this.hours[hour]) return
    this.scopedSessions.add(this.session)
    const old = this.turns.get(key)
    if (!old || hour < old.hour) {
      this.turns.set(key, {
        session: this.session,
        agent: !!p.root_turn_id && p.root_turn_id !== id,
        hour,
      })
    }
  }

  consume({ type, payload: p, timestamp }: RecordLine) {
    if (type === "session_meta") {
      this.reset()
      this.session = p.id ?? ""
      return
    }
    if (!this.session) return
    if (
      type === "turn_context" ||
      (type === "event_msg" && p.type === "task_started")
    ) {
      this.context = p.turn_id ?? ""
      return
    }
    const id = p.turn_id ?? this.context
    const key = this.session + "\0" + id
    const turn = this.turns.get(key)
    const hour = hourOf(timestamp)
    const h = this.hours[hour]
    if (type === "event_msg" && p.type === "token_count") {
      const total = p.info?.total_token_usage
      const usage = p.info?.last_token_usage
      if (
        !this.scopedSessions.has(this.session) ||
        !total ||
        !usage ||
        !Number.isSafeInteger(total.total_tokens)
      )
        return
      // Repeated status updates can appear in a different model's turn or another file.
      // Attribute each cumulative total to its earliest event before filtering by model.
      const signature = [
        this.session,
        total.total_tokens,
        total.input_tokens,
        total.output_tokens,
      ].join(":")
      const time = Date.parse(timestamp)
      const first = this.usageUpdates.get(signature)
      if (!Number.isFinite(time) || (first && first.time <= time)) return
      this.usageUpdates.set(signature, {
        time,
        hour,
        session: this.session,
        usage: h && turn && !this.conflicts.has(key) ? usage : undefined,
        includesReasoning: p.info?.last_usage_includes_reasoning !== false,
      })
      return
    }
    if (!h || !turn || this.conflicts.has(key)) return
    const groups = this.group(hour)
    const record = (kind: Directory, name: string, failed?: boolean) => {
      h[kind]++
      for (const bucket of groups) {
        bucket.sessions.add(turn.session)
        bucket.record(kind, name, turn.session, key, failed)
      }
    }
    if (type === "response_item") {
      const name = p.name ?? ""
      if (
        p.type === "function_call" &&
        p.call_id &&
        Object.hasOwn(toolCatalog, name) &&
        ["Agents", "Interaction"].includes(
          toolCatalog[name as keyof typeof toolCatalog][0]
        ) &&
        name !== "sleep" &&
        name !== "other" &&
        this.first("call:" + key + "\0" + p.call_id)
      ) {
        record("tools", name)
      }
      return
    }
    if (type !== "event_msg") return
    if (p.type === "task_complete" || p.type === "turn_aborted") {
      if (this.first("end:" + key)) {
        for (const bucket of this.group(turn.hour)) {
          if (p.type === "turn_aborted") bucket.data.interrupted++
          else {
            bucket.data.completed++
            if (typeof p.duration_ms === "number" && p.duration_ms >= 0)
              bucket.durations.push(p.duration_ms)
            if (
              typeof p.time_to_first_token_ms === "number" &&
              p.time_to_first_token_ms >= 0
            )
              bucket.latencies.push(p.time_to_first_token_ms)
          }
        }
      }
      if (this.context === id) this.context = ""
      return
    }
    const item = p.item
    if (
      p.type !== "item_completed" ||
      !item?.id ||
      !this.first("item:" + key + "\0" + item.type + ":" + item.id)
    )
      return
    const failed =
      item.status === "failed"
        ? true
        : item.status === "completed"
          ? false
          : undefined
    switch (item.type) {
      case "CommandExecution": {
        const nonzero = Number.isSafeInteger(item.exit_code)
          ? item.exit_code !== 0
          : undefined
        record("tools", "exec_command", nonzero)
        if (
          !Array.isArray(item.command) ||
          !item.command.every((v) => typeof v === "string")
        )
          return
        const commands = analyzeShell(item.command)
        const programs = new Set<string>()
        for (const command of commands) {
          record("commands", command.name, nonzero)
          if (command.name !== "other") programs.add(command.name)
          if (command.action)
            for (const bucket of groups)
              increment(bucket.data.actions, command.action)
        }
        for (const bucket of groups) bucket.pairPrograms(programs)
        break
      }
      case "McpToolCall": {
        const server = item.server ?? ""
        record(
          "tools",
          Object.hasOwn(mcpGroups, server)
            ? (mcpGroups[server] ?? "connectors")
            : "connectors",
          failed
        )
        break
      }
      case "Extension": {
        const kind = item.kind ?? ""
        record(
          "tools",
          Object.hasOwn(extensions, kind)
            ? (extensions[kind] ?? "other")
            : "other",
          failed
        )
        break
      }
      case "FileChange":
        record("tools", "apply_patch", failed)
        if (failed === false)
          for (const bucket of groups) tallyChanges(bucket, item)
        break
      case "PiTool": {
        const op = item.operation
        record(
          "tools",
          op === "read" || op === "write" || op === "edit" ? op : "other",
          failed
        )
        if (item.operation === "edit" && failed === false)
          for (const bucket of groups) tallyChanges(bucket, item)
        break
      }
      case "ImageView":
        record("tools", "view_image")
        break
    }
  }

  request(turn: string, id: string, timestamp: string, usage: TokenUsage) {
    if (!this.turns.has(this.session + "\0" + turn)) return
    const key = "request:" + this.session + "\0" + id
    if (this.usageUpdates.has(key)) return
    this.usageUpdates.set(key, {
      session: this.session,
      time: Date.parse(timestamp),
      hour: hourOf(timestamp),
      usage,
      includesReasoning: true,
    })
  }

  private tallyUsage() {
    for (const {
      hour,
      session,
      usage,
      includesReasoning,
    } of this.usageUpdates.values()) {
      const h = this.hours[hour]
      if (!h || !usage) continue
      const {
        input_tokens: input,
        cached_input_tokens: cached,
        cache_write_input_tokens: written = 0,
        reasoning_output_tokens: reasoning,
      } = usage
      const output = usage.output_tokens + (includesReasoning ? 0 : reasoning)
      if (
        ![input, output, cached, written, reasoning].every(
          (n) => Number.isSafeInteger(n) && n >= 0
        ) ||
        !(input + output)
      )
        continue
      if (cached + written > input || reasoning > output)
        throw Error("Inconsistent token counters in a model request.")
      const counts = { input, cached, written, output }
      const long = input > longContextThreshold
      h.tokens += input + output
      h.costNanoUsd += costNanoUsd(counts, long ? counts : undefined)
      for (const bucket of this.group(hour)) {
        bucket.sessions.add(session)
        const t = bucket.data.tokens
        for (const kind of tokenKinds) {
          t[kind] += counts[kind]
          if (long) t.long[kind] += counts[kind]
        }
        t.reasoning += reasoning
        t.requests++
      }
    }
  }

  finish(generatedAt = Date.now()): Report {
    this.tallyUsage()
    for (const [key, turn] of this.turns) {
      if (this.conflicts.has(key)) continue
      const hour = this.hours[turn.hour]
      if (!hour) continue
      hour.turns++
      for (const bucket of this.group(turn.hour)) {
        bucket.sessions.add(turn.session)
        bucket.data.turns++
        if (turn.agent) bucket.data.agentTurns++
      }
    }
    const report = {
      generatedAt,
      weekend: this.buckets.weekend.finish(),
      friday: this.buckets.friday.finish(),
      saturday: this.buckets.saturday.finish(),
      sunday: this.buckets.sunday.finish(),
      monday: this.buckets.monday.finish(),
      hours: this.hours,
    }
    assertPublic(report)
    return report
  }
}
