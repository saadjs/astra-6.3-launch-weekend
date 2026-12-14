import { createHash } from "node:crypto"
import { model, type Aggregator, type Item } from "./aggregate"

interface Call {
  id: string
  name: string
  type?: string
  status?: string
  arguments?: { command?: string; path?: string }
}

export interface PiEntry {
  id: string
  parentId?: string
  parentSession?: string
  timestamp: string
  type: string
  message?: {
    role: string
    model?: string
    responseId?: string
    stopReason?: string
    usage?: {
      input: number
      cacheRead?: number
      cacheWrite?: number
      reasoning?: number
      output: number
      totalTokens: number
    }
    content?: Call[]
    toolCallId?: string
    isError?: boolean
    nestedCalls?: { calls: Call[] }
    details?: { patch?: string }
  }
}

interface Turn {
  id: string
  timestamp: string
}

function tool(call: Call, id: string, failed?: boolean, patch?: string): Item {
  const { name, arguments: args } = call
  if (name === "bash") {
    // Pi reports tool errors, not process exit codes.
    return {
      type: "CommandExecution",
      id,
      command:
        typeof args?.command === "string"
          ? ["bash", "-c", args.command]
          : undefined,
    }
  }
  const item: Item = {
    type: "PiTool",
    id,
    operation:
      name === "read" || name === "edit" || name === "write" ? name : "other",
    status: failed === undefined ? undefined : failed ? "failed" : "completed",
  }
  if (
    name === "edit" &&
    typeof args?.path === "string" &&
    typeof patch === "string"
  )
    item.changes = { [args.path]: { type: "update", unified_diff: patch } }
  return item
}

// Forks retain the original entry IDs and timestamps but get a new session
// header. Choose the earliest copy before counting, independent of file order.
// Parent links may be rewritten when Pi drops labels from a branch.
function responseKey(entry: PiEntry) {
  const identity =
    entry.message?.responseId ||
    createHash("sha256").update(JSON.stringify(entry.message)).digest("hex")
  return [entry.id, entry.timestamp, identity].join("\0")
}

export class PiHistory {
  private owners = new Map<string, PiEntry>()
  private header?: PiEntry

  reset() {
    this.header = undefined
  }

  index(entry: PiEntry) {
    if (entry.type === "session") {
      this.header = entry
      return
    }
    if (
      !this.header?.id ||
      entry.type !== "message" ||
      entry.message?.role !== "assistant" ||
      entry.message.model !== model
    )
      return
    const key = responseKey(entry)
    const owner = this.owners.get(key)
    if (
      !owner ||
      Date.parse(this.header.timestamp) < Date.parse(owner.timestamp) ||
      (this.header.timestamp === owner.timestamp &&
        owner.parentSession &&
        !this.header.parentSession)
    )
      this.owners.set(key, this.header)
  }

  owns(session: string, entry: PiEntry) {
    const owner = this.owners.get(responseKey(entry))
    return !owner || owner.id === session
  }
}

export class PiSession {
  private session = ""
  private current?: Turn
  private parents = new Map<string, Turn>()
  private pending = new Map<string, { call: Call; turn: Turn }>()
  constructor(
    private aggregator: Aggregator,
    private history: PiHistory
  ) {}

  consume(entry: PiEntry) {
    const { type, id, timestamp, parentId, message: m } = entry
    if (type === "session") {
      this.session = id
      this.current = undefined
      this.parents.clear()
      this.pending.clear()
      this.aggregator.index({
        type: "session_meta",
        timestamp,
        payload: { id: "pi:" + id },
      })
      return
    }
    if (!this.session || !id) return
    // Follow the transcript tree when a conversation branches.
    let turn = parentId ? this.parents.get(parentId) : this.current
    if (type === "message" && m?.role === "user") turn = { id, timestamp }
    if (type === "message" && m?.role === "assistant" && !turn)
      turn = { id, timestamp }
    if (turn) this.parents.set(id, turn)
    this.current = turn
    if (type !== "message" || !m) return
    if (m.role === "assistant" && turn && m.model === model) {
      if (!this.history.owns(this.session, entry)) return
      const turn_id = turn.id
      this.aggregator.index({
        type: "turn_context",
        timestamp: turn.timestamp,
        payload: { model, turn_id },
      })
      const u = m.usage
      if (u) {
        const cached = u.cacheRead ?? 0
        const written = u.cacheWrite ?? 0
        this.aggregator.request(turn_id, m.responseId || id, timestamp, {
          input_tokens: u.input + cached + written,
          cached_input_tokens: cached,
          cache_write_input_tokens: written,
          output_tokens: u.output,
          reasoning_output_tokens: u.reasoning ?? 0,
          total_tokens: u.totalTokens,
        })
      }
      // Pi emits synthetic error results for truncated calls without running them.
      if (m.stopReason === "length") return
      if (Array.isArray(m.content))
        for (const call of m.content) {
          if (call.type === "toolCall" && call.id)
            this.pending.set(call.id, { call, turn })
        }
      if (m.stopReason === "stop" || m.stopReason === "aborted") {
        this.aggregator.consume({
          type: "event_msg",
          timestamp,
          payload: {
            type: m.stopReason === "aborted" ? "turn_aborted" : "task_complete",
            turn_id,
            duration_ms: Date.parse(timestamp) - Date.parse(turn.timestamp),
          },
        })
      }
    }
    if (m.role !== "toolResult" || !m.toolCallId) return
    const match = this.pending.get(m.toolCallId)
    if (!match) return
    this.pending.delete(m.toolCallId)
    const record = (item: Item) =>
      this.aggregator.consume({
        type: "event_msg",
        timestamp,
        payload: { type: "item_completed", turn_id: match.turn.id, item },
      })
    // The details summary duplicates nested calls and can truncate arguments.
    const nested = m.nestedCalls?.calls
    if (Array.isArray(nested) && nested.length) {
      for (const call of nested) {
        if (call.status !== "ok" && call.status !== "error") continue
        record(
          tool(call, match.call.id + "\0" + call.id, call.status === "error")
        )
      }
    } else record(tool(match.call, match.call.id, m.isError, m.details?.patch))
  }
}
