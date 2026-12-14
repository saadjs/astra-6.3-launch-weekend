"use client"

import { useState } from "react"
import {
  ArrowUpRight,
  Box,
  CircleDollarSign,
  CornerDownRight,
  Cpu,
  MessagesSquare,
  Terminal,
  Wrench,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import {
  sections,
  type Directory,
  type Period,
  type Section,
} from "@/data/catalog"
import {
  activity,
  data,
  directories,
  formatMetric,
  label,
  metricNames,
  number,
  ranked,
  resolveEntry,
  total,
  type Filters,
  type Metric,
} from "@/data/report"
import { costNanoUsd, dollars, money } from "@/data/pricing"
import { ActivityCard, Mix, Sparkline } from "./charts"
import { Header, Hero, Footer, icons } from "./controls"
import { Detail, DirectoryTable } from "./directory"
import { Usage } from "./usage"

const metrics: Metric[] = ["turns", "tools", "commands", "tokens", "cost"]
const metricIcons = {
  turns: MessagesSquare,
  tools: Wrench,
  commands: Terminal,
  tokens: Cpu,
  cost: CircleDollarSign,
}

function SummaryStrip({
  period,
  active,
  select,
}: {
  period: Period
  active: Metric
  select: (key: Metric) => void
}) {
  const hours = activity(period)
  return (
    <div className="totals">
      {metrics.map((metric) => {
        const values = hours.map((h) => h[metric])
        const sum =
          metric === "cost"
            ? dollars(hours.reduce((n, h) => n + h.costNanoUsd, 0))
            : values.reduce((a, b) => a + b, 0)
        const display = formatMetric(metric, sum, true)
        const full = formatMetric(metric, sum)
        const Icon = metricIcons[metric]
        const chart = values
          .filter((_, i) => i % 2 === 0)
          .map((v, i) => v + (values[2 * i + 1] ?? 0))
        return (
          <Button
            key={metric}
            variant="ghost"
            className="metric"
            data-metric={metric}
            aria-pressed={active === metric}
            aria-label={`Chart ${metricNames[metric].toLowerCase()} ${display}${full === display ? "" : " (" + full + ")"}`}
            onClick={() => select(metric)}
          >
            <span className="metric-name">
              <Icon data-icon="inline-start" />
              {metricNames[metric]}
            </span>{" "}
            <span className="metric-value">
              {display}
              <Sparkline values={chart} />
            </span>
          </Button>
        )
      })}
    </div>
  )
}

interface RankingProps {
  kind: Directory
  period: Period
  inspect: (id: string) => void
  go: (view: Section) => void
}
function Ranking({ kind, period, go, inspect }: RankingProps) {
  const Icon = icons[kind]
  const rows = ranked(period, kind).slice(0, 5)
  return (
    <Card className="panel ranking" data-metric={kind}>
      <CardHeader>
        <CardTitle>
          <h2>
            <Icon />
            Top {kind}
          </h2>
        </CardTitle>
        <CardAction>
          <Button
            size="sm"
            variant="ghost"
            className="more"
            aria-label={"View all " + kind}
            onClick={() => go(kind)}
          >
            View all <ArrowUpRight data-icon="inline-end" />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {rows.map((row, i) => (
          <Button
            variant="ghost"
            key={row.id}
            className="rank-row"
            onClick={() => inspect(row.id)}
            aria-label={`Inspect ${label(row.name)} ${number(row.count)} in ${kind}`}
          >
            <span
              className="rank-index"
              aria-hidden
              data-rank={String(i + 1).padStart(2, "0")}
            />
            <span className="row-name">{label(row.name)}</span>{" "}
            <span className="bar">
              <i
                style={{
                  width: (100 * row.count) / (rows[0]?.count ?? 1) + "%",
                }}
              />
            </span>
            <span className="amount">{number(row.count)}</span>
          </Button>
        ))}
        {!rows.length && (
          <p className="no-data">No {kind} recorded in this period.</p>
        )}
      </CardContent>
    </Card>
  )
}

function Findings({
  period,
  go,
}: {
  period: Period
  go: (s: Section) => void
}) {
  const { commands, tools, changes, tokens } = data[period]
  const fileEdits = changes.add + changes.update + changes.delete
  const runs = tools.exec_command?.count ?? 0
  const count = total(data[period], "commands")
  const fullInputCost = costNanoUsd(
    { ...tokens, cached: 0 },
    { ...tokens.long, cached: 0 }
  )
  const cacheDifference = dollars(
    fullInputCost - costNanoUsd(tokens, tokens.long)
  )
  const facts = [
    {
      to: "commands" as const,
      icon: Terminal,
      value: runs ? (count / runs).toFixed(1) : "—",
      title: "commands per shell run",
      text: `${number(Object.keys(commands).filter((k) => k !== "other").length)} named programs appeared across ${number(runs)} shell runs.`,
    },
    {
      to: "usage" as const,
      icon: Box,
      value: number(fileEdits),
      title: "file changes",
      text: `${number(changes.add)} additions, ${number(changes.update)} updates and ${number(changes.delete)} deletions through patches.`,
    },
    {
      to: "usage" as const,
      icon: Cpu,
      value: tokens.input
        ? ((tokens.cached / tokens.input) * 100).toFixed(1) + "%"
        : "—",
      title: "of input came from cache",
      text: `At full input rates, those cache reads would add ${money(cacheDifference)} to the estimate.`,
    },
  ]
  return (
    <section className="findings" aria-label="Highlights">
      {facts.map(({ icon: Icon, to, title, value, text }) => (
        <Button
          key={title}
          variant="ghost"
          onClick={() => go(to)}
          className="finding"
        >
          <Icon data-icon="inline-start" />
          <span>
            <b>{value}</b> {title}
            <small>{text}</small>
          </span>
          <CornerDownRight data-icon="inline-end" />
        </Button>
      ))}
    </section>
  )
}

export function Dashboard({
  filters,
  onChange,
}: {
  filters: Filters
  onChange: (next: Filters) => void
}) {
  const { view = "overview", day: period = "weekend", entry } = filters
  const [metric, setMetric] = useState<Metric>("tools")
  const selected = resolveEntry(entry, period)
  function go(page: Section, group?: string) {
    onChange({ view: page, entry: undefined, group })
  }
  function inspect(id: string) {
    onChange({ entry: id })
  }
  return (
    <div className="app">
      <a className="skip" href="#content">
        Skip to report
      </a>
      <Tabs
        aria-label="Weekend report"
        className="report"
        value={view}
        onValueChange={(v) => {
          if (v && Object.hasOwn(sections, v)) go(v as Section)
        }}
      >
        <Header period={period} go={go} inspect={inspect} />
        <main id="content">
          <Hero
            period={period}
            select={(day) => onChange({ day, entry: undefined })}
            view={view}
          />
          <div className="wrap body">
            <TabsContent value="overview">
              {view === "overview" && (
                <div className="overview">
                  <SummaryStrip
                    period={period}
                    active={metric}
                    select={setMetric}
                  />
                  <div className="charts">
                    <ActivityCard
                      period={period}
                      metric={metric}
                      setMetric={setMetric}
                      viewPricing={() => go("usage")}
                    />
                    <Mix
                      period={period}
                      openGroup={(group) => go("tools", group)}
                    />
                  </div>
                  <div className="rankings">
                    {directories.map((kind) => (
                      <Ranking
                        key={kind}
                        period={period}
                        kind={kind}
                        go={go}
                        inspect={inspect}
                      />
                    ))}
                  </div>
                  <Findings period={period} go={go} />
                </div>
              )}
            </TabsContent>
            {directories.map((kind) => (
              <TabsContent value={kind} key={kind}>
                {view === kind && (
                  <DirectoryTable
                    kind={kind}
                    period={period}
                    inspect={inspect}
                    group={filters.group ?? "All"}
                    setGroup={(group) => onChange({ group })}
                  />
                )}
              </TabsContent>
            ))}
            <TabsContent value="usage">
              {view === "usage" && <Usage period={period} />}
            </TabsContent>
          </div>
        </main>
      </Tabs>
      {selected && (
        <Detail
          period={period}
          row={selected}
          inspect={inspect}
          close={() => onChange({ entry: undefined })}
        />
      )}
      <Footer />
    </div>
  )
}
