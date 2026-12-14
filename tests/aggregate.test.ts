import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, test } from "vitest"
import { Aggregator, model, type RecordLine } from "../scripts/aggregate"
import { collect } from "../scripts/read"
import { analyzeShell } from "../scripts/commands"
import {
  assertPublic,
  serializeSnapshot,
  verifySnapshotText,
} from "../scripts/schema"
import { data, validateFilters } from "@/data/report"
import { costNanoUsd, dollars, emptyCounts, money } from "@/data/pricing"

const stamp = "2026-12-12T14:15:00Z"
function line(
  type: string,
  payload: RecordLine["payload"],
  timestamp = stamp
): RecordLine {
  return { timestamp, type, payload }
}
const session = line("session_meta", { id: "secret-session-id" })
const context = (id = "a", modelName = model, ts = stamp) =>
  line("turn_context", { model: modelName, turn_id: id, root_turn_id: id }, ts)
const event = (
  item: NonNullable<RecordLine["payload"]["item"]>,
  turn_id = "a",
  ts = stamp
) => line("event_msg", { type: "item_completed", turn_id, item }, ts)
const command = (cmd: string, id = "shell", turn_id = "a", exit_code = 0) =>
  event(
    {
      type: "CommandExecution",
      id,
      command: ["/bin/sh", "-lc", cmd],
      exit_code,
    },
    turn_id
  )
const token = (total: number) =>
  line("event_msg", {
    type: "token_count",
    info: {
      last_token_usage: {
        input_tokens: 60,
        output_tokens: 40,
        reasoning_output_tokens: 25,
        cached_input_tokens: 30,
        total_tokens: 100,
      },
      total_token_usage: {
        input_tokens: total - 40,
        output_tokens: 40,
        reasoning_output_tokens: 25,
        cached_input_tokens: 30,
        total_tokens: total,
      },
    },
  })

function report(...input: RecordLine[]) {
  const a = new Aggregator()
  const lines = [session, ...input]
  for (const l of lines) a.index(l)
  a.reset()
  for (const l of lines) a.consume(l)
  return a.finish()
}

describe("Astra scope", () => {
  test("joins late completions, ignores neighboring models and stops at the Monday cutoff", () => {
    const r = report(
      context("early", model, "2026-12-11T04:59:59Z"),
      command("node", "first", "early"),
      context("a", model, "2026-12-11T05:00:00Z"),
      context("b", "other"),
      token(500),
      command("git status", "n", "b"),
      command("cat ./hidden", "x", "a"),
      context("monday", model, "2026-12-14T12:45:00Z"),
      command("ls", "m", "monday")
    )
    expect(r.weekend.turns).toEqual(1)
    expect(r.friday.turns).toEqual(1)
    expect(Object.keys(r.saturday.commands)).toEqual(["cat"])
    expect(r.weekend.tokens.requests).toEqual(0)
  })
  test("includes the last millisecond before the Monday cutoff", () => {
    const r = report(context("last", model, "2026-12-14T12:44:59.999Z"))
    expect(r.monday.turns).toBe(1)
    expect(r.hours[79]?.turns).toBe(1)
  })
  test("excludes conflicting model labels even for previously seen turns", () => {
    const r = report(
      context(),
      command("git diff"),
      context("a", "not-astra"),
      context("b"),
      command("ls", "ls", "b")
    )
    expect(Object.keys(r.weekend.commands)).toEqual(["ls"])
  })
  test("does not charge a previous model's repeated usage even when files arrive out of order", () => {
    const previous = [
      session,
      context("other", "other-model"),
      { ...token(100), timestamp: "2026-12-12T14:14:00Z" },
    ]
    const current = [session, context(), token(100), token(200)]
    for (const lines of [
      [...previous, ...current],
      [...current, ...previous],
    ]) {
      const r = report(...lines)
      expect(r.weekend.tokens).toMatchObject({
        requests: 1,
        input: 60,
        output: 40,
      })
      expect(r.hours.reduce((sum, hour) => sum + hour.tokens, 0)).toBe(100)
    }
  })
  test("only deduplicates repeated tool IDs within their own session and turn", () => {
    const agent = line("response_item", {
      type: "function_call",
      name: "spawn_agent",
      call_id: "reused",
    })
    const calls = [context(), command("git status"), agent]
    const r = report(
      ...calls,
      ...calls,
      context("b"),
      command("git diff", "shell", "b"),
      agent,
      line("session_meta", { id: "second" }),
      ...calls
    )
    for (const row of [
      r.weekend.commands.git,
      r.weekend.tools.exec_command,
      r.weekend.tools.spawn_agent,
    ])
      expect(row).toMatchObject({ count: 3, turns: 3, sessions: 2 })
  })
  test("counts shell activity with no exit code without inventing outcomes", () => {
    const r = report(
      context(),
      ...["completed", "failed"].map((status) =>
        event({ type: "CommandExecution", id: status, status, command: ["ls"] })
      ),
      command("ls", "ok"),
      command("ls", "exit", "a", 1)
    )
    for (const row of [r.weekend.commands.ls, r.weekend.tools.exec_command])
      expect(row).toMatchObject({ count: 4, measured: 2, failed: 1 })
  })
  test("does not count duplicate histories, repeated usage updates or token subsets twice", () => {
    const block = [
      session,
      context(),
      token(300),
      token(300),
      command("git status"),
      token(400),
    ]
    const r = report(...block, ...block)
    expect(r.weekend.turns).toBe(1)
    expect(r.weekend.commands.git?.count).toBe(1)
    expect(r.weekend.tokens).toEqual({
      input: 120,
      output: 80,
      cached: 60,
      written: 0,
      reasoning: 50,
      requests: 2,
      long: emptyCounts(),
    })
    expect(r.hours.reduce((sum, h) => sum + h.tokens, 0)).toBe(200)
  })
  test("accepts matching archived sessions and Unicode separators embedded in a record", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "test-report-"))
    try {
      const archive = join(tmp, "archived_sessions")
      await mkdir(archive)
      const file = join(archive, "sample.jsonl")
      const cutoff = "2026-12-12T14:16:00Z"
      await writeFile(
        file,
        [
          session,
          context(),
          command('echo "prefix\u2028end"'),
          command("ls", "another"),
          { ...command("git status", "after"), timestamp: cutoff },
        ]
          .map((r) => JSON.stringify(r))
          .join("\n") + "\n"
      )
      const { report: r, incomplete } = await collect(tmp, Date.parse(cutoff))
      expect(incomplete).toBe(0)
      expect(r.generatedAt).toBe(Date.parse(cutoff))
      expect(r.weekend.commands.git).toBeUndefined()
      expect(r.weekend.tools.exec_command?.count).toBe(2)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })
  test("rejects corrupt records but tolerates an unfinished write at the end of an active transcript", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "test-report-"))
    const valid =
      [session, context(), command("ls")]
        .map((r) => JSON.stringify(r))
        .join("\n") + "\n"
    const partial = '{"payload":"private-fragment'
    const cutoff = Date.parse(stamp) + 1000
    try {
      await mkdir(join(tmp, "sessions"))
      const file = join(tmp, "sessions", "active.jsonl")
      await writeFile(file, valid + partial)
      const result = await collect(tmp, cutoff)
      expect(result.incomplete).toBe(1)
      expect(result.report.weekend.commands.ls?.count).toBe(1)
      await writeFile(
        file,
        valid + partial + "\n" + JSON.stringify(command("git diff", "second"))
      )
      await expect(collect(tmp, cutoff)).rejects.toThrow(
        /^Invalid transcript record\. The previous snapshot has been preserved\.$/
      )
      await writeFile(file, valid)
      await mkdir(join(tmp, "archived_sessions"))
      await writeFile(
        join(tmp, "archived_sessions", "old.jsonl"),
        valid + partial
      )
      await expect(collect(tmp, cutoff)).rejects.toThrow(
        "Invalid transcript record"
      )
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })
})

describe("Standard API token costs", () => {
  test("charges each category once, changes rates per request and keeps fractional cents", () => {
    const request = (input: number) => {
      const usage = {
        input_tokens: input,
        cached_input_tokens: 120_000,
        cache_write_input_tokens: 50_000,
        output_tokens: 20_000,
        reasoning_output_tokens: 10_000,
        total_tokens: input + 20_000,
      }
      return line("event_msg", {
        type: "token_count",
        info: { total_token_usage: usage, last_token_usage: usage },
      })
    }
    const r = report(
      context(),
      request(272_000),
      request(272_001),
      request(272_001)
    )
    const t = r.weekend.tokens
    expect(t.requests).toBe(2)
    expect(t.long).toEqual({
      input: 272_001,
      cached: 120_000,
      written: 50_000,
      output: 20_000,
    })
    const cost = costNanoUsd(t, t.long)
    // 102,000 × $8 + 120,000 × $0.40 + 50,000 × $10 + 20,000 × $40 per million, then long-context rates.
    expect(dollars(cost)).toBeCloseTo(2.164 + 3.928016, 8)
    expect(money(dollars(cost))).toBe("$6.09")
    expect(r.hours.reduce((sum, h) => sum + h.costNanoUsd, 0)).toEqual(cost)
  })
  test("rejects overlapping cache counts, invalid generation metadata and unreconciled costs", () => {
    const bad = structuredClone(data)
    bad.weekend.tokens.written = bad.weekend.tokens.input
    expect(() => assertPublic(bad)).toThrow()
    expect(() => assertPublic({ ...data, generatedAt: "unreviewed" })).toThrow()
    const wrong = structuredClone(data)
    const first = wrong.hours[0]
    if (first) first.costNanoUsd++
    expect(() => assertPublic(wrong)).toThrow()
  })
})

describe("public data boundary", () => {
  test("rejects stripped or duplicate keys and never echoes malformed input", () => {
    for (const key of [
      "commands",
      "tools",
      "actions",
      "pairs",
      "changes",
    ] as const) {
      const altered = structuredClone(data)
      const dict =
        key === "changes"
          ? altered.weekend.changes.languages
          : altered.weekend[key]
      Object.defineProperty(dict, "__proto__", {
        value: "hidden",
        enumerable: true,
      })
      expect(() => assertPublic(JSON.parse(JSON.stringify(altered)))).toThrow()
    }
    const valid = serializeSnapshot(data)
    expect(() => verifySnapshotText(valid)).not.toThrow()
    expect(() =>
      verifySnapshotText(valid.replaceAll("\n", "\r\n"))
    ).not.toThrow()
    expect(() =>
      verifySnapshotText(valid.replace("{", '{"generatedAt":"hidden",'))
    ).toThrow("Unexpected snapshot encoding")
    expect(() => verifySnapshotText('{"private-fragment"')).toThrow(
      /^The snapshot is not valid JSON\.$/
    )
  })
  test("rejects inconsistent daily breakdowns, subcommands, file types and outcomes", () => {
    const altered = structuredClone(data)
    altered.weekend.changes.languages.Other =
      (altered.weekend.changes.languages.Other ?? 0) + 1
    expect(() => assertPublic(altered)).toThrow()
    const outcome = structuredClone(data)
    outcome.weekend.completed = outcome.weekend.turns + 1
    expect(() => assertPublic(outcome)).toThrow()
    const skew = structuredClone(data)
    skew.weekend.changes.insertions++
    expect(() => assertPublic(skew)).toThrow()
    const subcommand = structuredClone(data)
    subcommand.weekend.actions["git status"] =
      (data.weekend.commands.git?.count ?? 0) + 1
    expect(() => assertPublic(subcommand)).toThrow()
  })
  test("parses shell names and split flags without treating script arguments as commands", () => {
    for (const argv of [
      ["/bin/dash", "-c"],
      ["ksh", "-lc"],
      ["/bin/bash", "-l", "-c"],
      ["bash", "--noprofile", "-o", "pipefail", "-c"],
    ])
      expect(
        analyzeShell([...argv, "git diff | head"]).map((row) => row.name)
      ).toEqual(["git", "head"])
    expect(analyzeShell(["bash", "script", "-c", "git diff"])).toEqual([
      { name: "bash", action: undefined },
    ])
  })
  test("counts a pair once per shell run and suppresses uncommon and unknown pairings", () => {
    const r = report(
      context(),
      ...["one", "two", "three"].map((id) =>
        command("git status && git diff | head -10 ; private-tool", id)
      ),
      command("ls | head", "last")
    )
    expect(r.weekend.pairs).toEqual({ git: { head: 3 }, head: { git: 3 } })
    expect(r.saturday.pairs).toEqual(r.weekend.pairs)
    expect(r.friday.pairs).toEqual({})
    r.weekend.pairs.git = { "private-program": 3 }
    expect(() => assertPublic(r)).toThrow()
  })
  test("recognizes real shell syntax without evaluating it or including arguments, here-doc text or comments", () => {
    const commands = analyzeShell([
      "/bin/zsh",
      "-lc",
      `FOO=1 git -C /hidden/path status | head -15
cat <<'DATA'
npm install hidden
DATA
echo "ls && git add secret" # rg text
pnpm test && ./private-tool`,
    ])
    expect(commands.map((c) => c.name)).toEqual([
      "git",
      "head",
      "cat",
      "echo",
      "pnpm",
      "other",
    ])
    expect(commands[0]?.action).toEqual("git status")
    expect(commands[4]?.action).toEqual("pnpm test")
    expect(JSON.stringify(commands)).not.toContain("hidden")
  })
  test("includes local chats regardless of project assignment and discards the assignment", async () => {
    const tmp = await mkdtemp(join(tmpdir(), "test-report-"))
    try {
      for (const [i, folder] of ["sessions", "archived_sessions"].entries()) {
        await mkdir(join(tmp, folder))
        const meta = {
          ...session,
          payload: {
            id: "secret-id-" + i,
            project_id: i ? "secret-project" : null,
          },
        }
        const lines = [
          meta,
          context("turn-" + i),
          command("ls", "item-" + i, "turn-" + i),
        ]
        await writeFile(
          join(tmp, folder, "record.jsonl"),
          lines.map((x) => JSON.stringify(x)).join("\n")
        )
      }
      const { report: r } = await collect(tmp, Date.parse(stamp) + 1000)
      expect(r.weekend.sessions).toBe(2)
      expect(r.weekend.turns).toBe(2)
      expect(r.weekend.commands.ls?.count).toBe(2)
      expect(JSON.stringify(r)).not.toMatch(/secret|project_id/)
    } finally {
      await rm(tmp, { recursive: true, force: true })
    }
  })
  test("reports program outcomes without exposing file names or arguments", () => {
    const r = report(context(), command("sed -n 2p private-file", "f", "a", 1))
    expect(r.weekend.commands.sed?.failed).toBe(1)
    expect(JSON.stringify(r)).not.toContain("private")
  })
  test("keeps content, paths, connector identifiers and prompt text out of the result", () => {
    const r = report(
      context(),
      command(
        "custom-secret-program --name=secret-person && git checkout secret-project"
      ),
      event({
        id: "secret",
        type: "McpToolCall",
        server: "secret-service",
        status: "completed",
      }),
      event({
        id: "edits",
        type: "FileChange",
        status: "completed",
        changes: {
          "/secret-folder/secret.ts": {
            type: "add",
            content: "secret\ncode\n",
          },
          "secret.md": {
            type: "update",
            unified_diff: "@@ -1 +1 @@\n-secret\n+secret2\n",
          },
        },
      }),
      line("response_item", { type: "message", name: "secret prompt" })
    )
    expect(r.weekend.commands.other?.count).toBe(1)
    expect(r.weekend.tools.connectors?.count).toBe(1)
    expect(r.weekend.changes).toMatchObject({
      insertions: 3,
      removals: 1,
      add: 1,
      update: 1,
      languages: { TypeScript: 1, Markdown: 1 },
    })
    expect(JSON.stringify(r)).not.toMatch(
      /secret|custom-|project|prompt|\.ts|\.md|\//i
    )
  })
  test("blocks unknown fields, unknown labels and invalid totals before production builds", () => {
    expect(() => assertPublic(data)).not.toThrow()
    const altered = structuredClone(data)
    altered.weekend.tools["private.tool"] = {
      count: 1,
      failed: 0,
      measured: 1,
      turns: 1,
      sessions: 1,
    }
    expect(() => assertPublic(altered)).toThrow()
    expect(() =>
      assertPublic({ ...data, metadata: { path: "hidden" } })
    ).toThrow()
    const bad = structuredClone(data)
    bad.weekend.tokens.input++
    expect(() => assertPublic(bad)).toThrow()
    const wrong = structuredClone(data)
    wrong.weekend.tokens.cached = -1
    expect(() => assertPublic(wrong)).toThrow()
  })
  test("only known query parameters can select data", () => {
    expect(
      validateFilters({
        day: "friday",
        view: "commands",
        entry: "commands.git",
        extra: true,
      })
    ).toEqual({ day: "friday", view: "commands", entry: "commands.git" })
    expect(
      validateFilters({
        day: "__proto__",
        view: "constructor",
        entry: "commands.private-tool",
      })
    ).toEqual({})
    expect(validateFilters({ view: "tools", group: "Shell" })).toEqual({
      view: "tools",
      group: "Shell",
    })
    expect(validateFilters({ view: "commands", group: "Shell" })).toEqual({
      view: "commands",
    })
    expect(validateFilters({ view: "commands", group: "private" })).toEqual({
      view: "commands",
    })
  })
})

test("merges only Astra Pi responses and matched results, without exposing transcript values", async () => {
  const tmp = await mkdtemp(join(tmpdir(), "pi-report-"))
  try {
    const pi = join(tmp, "pi")
    const dir = join(pi, "sessions", "private-project")
    await mkdir(dir, { recursive: true })
    await mkdir(join(tmp, "sessions"))
    await writeFile(
      join(tmp, "sessions", "chat.jsonl"),
      [session, context(), command("ls")]
        .map((x) => JSON.stringify(x))
        .join("\n")
    )
    const message = (id: string, role: string, fields: object = {}) => ({
      type: "message",
      id,
      message: { role, ...fields },
    })
    const usage = {
      input: 10,
      cacheRead: 20,
      cacheWrite: 5,
      output: 6,
      reasoning: 2,
      totalTokens: 41,
    }
    const call = (id: string, name: string, args: object = {}) => ({
      type: "toolCall",
      id,
      name,
      arguments: args,
    })
    const calls = [
      {
        ...call("nested", "bash", {
          command: "git status private-argument | head",
        }),
        status: "ok",
      },
      { ...call("nested2", "private-plugin"), status: "error" },
    ]
    const entries = [
      { type: "session", id: "secret-session-id", cwd: "private-project" },
      message("a", "user", { content: "private-prompt" }),
      message("b", "assistant", {
        model: "other",
        usage,
        content: [call("ignored", "bash", { command: "pwd" })],
      }),
      message("c", "assistant", {
        model,
        usage,
        content: [
          call("wrapper", "private-wrapper"),
          call("edit", "edit", { path: "private-file.ts" }),
        ],
      }),
      message("d", "toolResult", { toolCallId: "ignored" }),
      message("e", "toolResult", {
        toolCallId: "wrapper",
        nestedCalls: { calls },
        details: { calls },
      }),
      message("f", "toolResult", {
        toolCallId: "edit",
        isError: false,
        details: { patch: "@@ -1 +1 @@\n-private-old\n+private-new" },
      }),
      message("g", "assistant", { model, usage, stopReason: "stop" }),
      message("h", "user"),
      message("i", "assistant", { model: "other", usage }),
      {
        ...message("j", "assistant", { model, usage }),
        timestamp: "2026-12-13T12:00:00Z",
      },
    ]
    const lines = entries
      .map((entry) => JSON.stringify({ timestamp: stamp, ...entry }))
      .join("\n")
    for (const file of ["a", "b"])
      await writeFile(join(dir, file + ".jsonl"), lines)
    const { report: combined } = await collect(
      tmp,
      Date.parse(stamp) + 1000,
      pi
    )
    const w = combined.weekend
    expect(w).toMatchObject({
      sessions: 2,
      turns: 2,
      completed: 1,
      tokens: {
        input: 70,
        cached: 40,
        written: 10,
        output: 12,
        reasoning: 4,
        requests: 2,
      },
      tools: {
        exec_command: { count: 2, measured: 1 },
        other: { count: 1, failed: 1 },
        edit: { count: 1 },
      },
      changes: {
        update: 1,
        insertions: 1,
        removals: 1,
        languages: { TypeScript: 1 },
      },
      actions: { "git status": 1 },
    })
    expect(Object.keys(w.commands).sort()).toEqual(["git", "head", "ls"])
    expect(serializeSnapshot(combined)).not.toMatch(/private-|secret-session/)
    await writeFile(join(dir, "bad.jsonl"), '{"private-secret":\n')
    await expect(collect(tmp, Date.parse(stamp) + 1000, pi)).rejects.toThrow(
      "Invalid transcript record"
    )
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})

test("Pi counts shared fork history once and keeps new activity across midnight", async () => {
  const tmp = await mkdtemp(join(tmpdir(), "pi-fork-"))
  try {
    const dir = join(tmp, "sessions")
    await mkdir(dir)
    const before = "2026-12-12T04:59:58Z"
    const after = "2026-12-12T05:00:01Z"
    const usage = { input: 10, output: 2, totalTokens: 12 }
    const bash = (id: string, script: string) => ({
      id,
      type: "toolCall",
      name: "bash",
      arguments: { command: script },
    })
    const message = (
      id: string,
      parentId: string | null,
      role: string,
      fields: object = {},
      timestamp = after
    ) => ({
      type: "message",
      id,
      parentId,
      timestamp,
      message: { role, ...fields },
    })
    const shared = [
      message("u", null, "user", {}, before),
      message(
        "a",
        "u",
        "assistant",
        {
          model,
          usage,
          stopReason: "toolUse",
          content: [bash("run", "git status")],
        },
        before
      ),
      message("r", "a", "toolResult", { toolCallId: "run" }),
      message("done", "r", "assistant", { model, usage, stopReason: "stop" }),
    ]
    const save = (file: string, entries: object[]) =>
      writeFile(
        join(dir, file),
        entries.map((entry) => JSON.stringify(entry)).join("\n")
      )
    await save("z-parent.jsonl", [
      { type: "session", id: "parent", timestamp: before },
      ...shared,
    ])
    await save("b-copy.jsonl", [
      {
        type: "session",
        id: "copy",
        timestamp: after,
        parentSession: join(dir, "z-parent.jsonl"),
      },
      ...shared,
    ])
    await save("a-child.jsonl", [
      {
        type: "session",
        id: "child",
        timestamp: after,
        parentSession: join(dir, "z-parent.jsonl"),
      },
      ...shared,
      message("u2", "done", "user"),
      message("cut", "u2", "assistant", {
        model,
        usage,
        stopReason: "length",
        content: [bash("skip", "pwd")],
      }),
      message("rejected", "cut", "toolResult", {
        toolCallId: "skip",
        isError: true,
      }),
      message("retry", "rejected", "assistant", {
        model,
        usage,
        stopReason: "toolUse",
        content: [{ type: "toolCall", name: "wrapper", id: "batch" }],
      }),
      message("result", "retry", "toolResult", {
        toolCallId: "batch",
        nestedCalls: {
          calls: [
            { ...bash("first", "ls"), status: "ok" },
            { ...bash("second", "whoami"), status: "unfinished" },
          ],
        },
      }),
      message("abort", "result", "assistant", { model, stopReason: "aborted" }),
    ])
    const { report: r } = await collect(
      join(tmp, "missing"),
      Date.parse(after) + 1000,
      tmp
    )
    expect(r.weekend).toMatchObject({
      sessions: 2,
      turns: 2,
      completed: 1,
      interrupted: 1,
      durationMedian: 3000,
      tokens: { requests: 4, input: 40, output: 8 },
      tools: { exec_command: { count: 2 } },
    })
    expect(Object.keys(r.weekend.commands).sort()).toEqual(["git", "ls"])
    expect(r.friday).toMatchObject({
      turns: 1,
      completed: 1,
      tokens: { requests: 1 },
      tools: {},
    })
    expect(r.saturday).toMatchObject({
      turns: 1,
      interrupted: 1,
      tokens: { requests: 3 },
      commands: { git: { count: 1 }, ls: { count: 1 } },
    })
    expect(r.hours[23]).toMatchObject({ turns: 1, commands: 0, tokens: 12 })
    expect(r.hours[24]).toMatchObject({ turns: 1, commands: 2, tokens: 36 })
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
})
