import { isDeepStrictEqual } from "node:util"
import { hourCount } from "./window"
import { z } from "zod"
import {
  commandGroups,
  days,
  languages,
  toolCatalog,
} from "../src/data/catalog"
import { publicSubcommands } from "./commands"
import { costNanoUsd, priceRows, tokenKinds } from "../src/data/pricing"

const count = z.int().nonnegative()
const namedCommand = z
  .string()
  .refine((name) => name !== "other" && Object.hasOwn(commandGroups, name))
const counters = { input: count, cached: count, written: count, output: count }
const row = z.strictObject({
  count,
  sessions: count,
  turns: count,
  failed: count,
  measured: count,
})
const publicRows = (catalog: object) =>
  z.record(
    z.string().refine((key) => Object.hasOwn(catalog, key)),
    row
  )
const breakdown = z.strictObject({
  sessions: count,
  turns: count,
  agentTurns: count,
  completed: count,
  interrupted: count,
  durationMedian: count,
  durationP90: count,
  latencyMedian: count,
  commands: publicRows(commandGroups),
  pairs: z.record(namedCommand, z.record(namedCommand, z.int().min(3))),
  actions: z.record(
    z.string().refine((key) => publicSubcommands.includes(key)),
    count
  ),
  tools: publicRows(toolCatalog),
  tokens: z.strictObject({
    ...counters,
    reasoning: count,
    requests: count,
    long: z.strictObject(counters),
  }),
  changes: z.strictObject({
    add: count,
    update: count,
    delete: count,
    insertions: count,
    removals: count,
    languages: z.partialRecord(z.enum(languages), count),
  }),
})
const hour = z.strictObject({
  commands: count,
  tools: count,
  turns: count,
  tokens: count,
  costNanoUsd: count,
})
const shape = z.strictObject({
  generatedAt: z.int().positive().max(8_640_000_000_000_000),
  weekend: breakdown,
  friday: breakdown,
  saturday: breakdown,
  sunday: breakdown,
  monday: breakdown,
  hours: z.array(hour).length(hourCount),
})

export type Summary = z.infer<typeof breakdown>
export type RowStats = z.infer<typeof row>
export type Report = z.infer<typeof shape>
export type Hour = z.infer<typeof hour>

export function serializeSnapshot(report: Report) {
  return JSON.stringify(report, null, 2) + "\n"
}

export function verifySnapshotText(text: string) {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw Error("The snapshot is not valid JSON.")
  }
  assertPublic(data)
  // Check the bytes that will be committed, including duplicate keys lost by JSON.parse.
  if (text.replaceAll("\r\n", "\n") !== serializeSnapshot(data))
    throw Error(
      "Unexpected snapshot encoding. Regenerate with npm run snapshot."
    )
}

export function assertPublic(data: unknown): asserts data is Report {
  const result = shape.safeParse(data)
  // The app imports the original object, so parsing must never discard a field.
  if (!result.success || !isDeepStrictEqual(data, result.data))
    throw Error("The snapshot contains an invalid field, label or value.")
  if (!result.data.weekend.turns)
    throw Error("No matching turns. The current snapshot has been preserved.")
  for (const [index, period] of [...days, "weekend" as const].entries()) {
    const group = result.data[period]
    const hours =
      period === "weekend"
        ? result.data.hours
        : result.data.hours.slice(index * 24, index * 24 + 24)
    const sum = (key: keyof Hour) => hours.reduce((acc, h) => acc + h[key], 0)
    const { input, output, reasoning, long } = group.tokens
    const {
      add,
      update,
      delete: removed,
      languages: fileCounts,
    } = group.changes
    const actionsByProgram = new Map<string, number>()
    for (const [action, n] of Object.entries(group.actions)) {
      const program = action.slice(0, action.indexOf(" "))
      const total = (actionsByProgram.get(program) ?? 0) + n
      if (total > (group.commands[program]?.count ?? 0))
        throw Error("Inconsistent subcommand totals.")
      actionsByProgram.set(program, total)
    }
    if (
      group.completed + group.interrupted > group.turns ||
      group.durationMedian > group.durationP90 ||
      Object.values(fileCounts).reduce((n, value) => n + value, 0) !==
        add + update + removed
    )
      throw Error("Inconsistent turn outcomes or file changes.")
    for (const [name, others] of Object.entries(group.pairs)) {
      const partners = Object.entries(others)
      if (
        partners.length > 3 ||
        partners.some(
          ([other, n]) =>
            other === name ||
            n > (group.commands[name]?.count ?? 0) ||
            n > (group.commands[other]?.count ?? 0) ||
            n > (group.tools.exec_command?.count ?? 0)
        )
      )
        throw Error("Inconsistent program pairs.")
    }
    if (
      priceRows(group.tokens, long).some(
        (r) => r.normal < 0 || r.extended < 0
      ) ||
      sum("costNanoUsd") !== costNanoUsd(group.tokens, long) ||
      reasoning > output ||
      group.agentTurns > group.turns ||
      sum("tokens") !== input + output ||
      sum("turns") !== group.turns
    ) {
      throw Error("Inconsistent turn or token totals.")
    }
    for (const kind of ["commands", "tools"] as const) {
      const rows = Object.values(group[kind])
      if (
        rows.some(
          (r) =>
            r.measured > r.count ||
            r.failed > r.measured ||
            r.sessions > group.sessions ||
            r.sessions > r.count ||
            r.turns > r.count
        ) ||
        sum(kind) !== rows.reduce((acc, r) => acc + r.count, 0)
      )
        throw Error("Inconsistent activity totals.")
    }
  }
  const daily = days.map((day) => result.data[day])
  const weekend = result.data.weekend
  function reconcile(read: (group: Summary) => number) {
    if (daily.reduce((n, group) => n + read(group), 0) !== read(weekend))
      throw Error("Inconsistent daily totals.")
  }
  for (const key of [...tokenKinds, "requests", "reasoning"] as const)
    reconcile((group) => group.tokens[key])
  for (const key of tokenKinds) reconcile((group) => group.tokens.long[key])
  for (const key of ["completed", "interrupted", "agentTurns"] as const)
    reconcile((group) => group[key])
  for (const key of [
    "add",
    "update",
    "delete",
    "insertions",
    "removals",
  ] as const)
    reconcile((group) => group.changes[key])
  for (const name of languages)
    reconcile((group) => group.changes.languages[name] ?? 0)
  for (const action of publicSubcommands)
    reconcile((group) => group.actions[action] ?? 0)
  for (const kind of ["tools", "commands"] as const) {
    const names = new Set(
      [weekend, ...daily].flatMap((group) => Object.keys(group[kind]))
    )
    for (const name of names)
      for (const key of ["count", "measured", "failed"] as const)
        reconcile((group) => group[kind][name]?.[key] ?? 0)
  }
}
