"use client"

import { useState } from "react"
import {
  ArrowUpRight,
  CircleDollarSign,
  Clock,
  Cpu,
  FileDiff,
  GitBranch,
} from "lucide-react"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableRow,
  TableCell,
  TableHead,
  TableHeader,
} from "@/components/ui/table"
import {
  data,
  duration,
  number,
  percent,
  type Metric,
  type Summary,
} from "@/data/report"
import {
  costNanoUsd,
  dollars,
  money,
  priceRows,
  pricingSource,
  rates,
  longContextThreshold,
} from "@/data/pricing"
import type { Period } from "@/data/catalog"
import { ActivityCard } from "./charts"

function Measures({ rows }: { rows: [string, string | number][] }) {
  return (
    <dl className="measures">
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{typeof value === "string" ? value : number(value)}</dd>
        </div>
      ))}
    </dl>
  )
}

function Pricing({ tokens }: { tokens: Summary["tokens"] }) {
  const amounts = priceRows(tokens, tokens.long)
  const total = costNanoUsd(tokens, tokens.long)
  const hasLong = tokens.long.input > 0
  const colors = [
    "var(--series-2)",
    "var(--series-3)",
    "var(--series-4)",
    "var(--series-5)",
  ]
  return (
    <Card className="panel pricing" data-metric="cost">
      <CardHeader>
        <CardTitle>
          <h2>
            <CircleDollarSign />
            Estimated token cost
          </h2>
        </CardTitle>
        <strong className="price-total">{money(dollars(total))}</strong>
        <div className="price-bar" aria-hidden>
          {amounts.map((row, i) => (
            <i
              key={row.key}
              style={{
                background: colors[i],
                width: (total ? (100 * row.costNanoUsd) / total : 0) + "%",
              }}
            />
          ))}
        </div>
        <CardDescription>
          Standard API rates in USD. The total is calculated before rounding
          each row. Subscriptions, tool fees and tier adjustments are excluded.
        </CardDescription>
        <a href={pricingSource} target="_blank" rel="noopener noreferrer">
          OpenAI pricing <ArrowUpRight aria-hidden />
        </a>
      </CardHeader>
      <CardContent>
        <Table aria-label="Estimated token costs at Standard API rates">
          <TableHeader>
            <TableRow>
              <TableHead>Token type</TableHead>
              <TableHead>Tokens</TableHead>
              <TableHead className="price-rate">Rate / 1M</TableHead>
              <TableHead>Cost</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {amounts.map((row, i) => {
              const rate =
                money(rates.standard[row.key]) +
                (hasLong ? " / " + money(rates.long[row.key]) : "")
              return (
                <TableRow key={row.key}>
                  <TableHead scope="row">
                    <span>
                      <i style={{ background: colors[i] }} />
                      {row.label}
                    </span>
                    <small>{rate} / 1M</small>
                  </TableHead>
                  <TableCell>{number(row.tokens)}</TableCell>
                  <TableCell className="price-rate">{rate}</TableCell>
                  <TableCell>{money(dollars(row.costNanoUsd))}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        {hasLong && (
          <p>
            Rates show short / long context. Above{" "}
            {number(longContextThreshold)} input tokens, the higher rates apply
            to the full request.
          </p>
        )}
        {tokens.written > 0 && (
          <p>Cache writes use the default 30-minute rate.</p>
        )}
      </CardContent>
    </Card>
  )
}
export function Usage({ period }: { period: Period }) {
  const [metric, setMetric] = useState<Metric>("tokens")
  const s = data[period]
  const { tokens: t, changes: c } = s
  const run = s.tools.exec_command
  const edits = c.add + c.delete + c.update
  const languages = Object.entries(c.languages).sort((a, b) => b[1] - a[1])
  return (
    <div className="usage">
      <Pricing tokens={t} />
      <div className="charts">
        <ActivityCard metric={metric} setMetric={setMetric} period={period} />
        <Card className="panel">
          <CardHeader>
            <CardTitle>
              <h2>
                <Clock />
                Turn timing
              </h2>
            </CardTitle>
            <CardDescription>
              Across completed turns with recorded timings.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Measures
              rows={[
                ["Median duration", duration(s.durationMedian)],
                ["90th percentile", duration(s.durationP90)],
                ["Median time to first token", duration(s.latencyMedian)],
                ["Turns completed", s.completed],
                ["Turns interrupted", s.interrupted],
              ]}
            />
          </CardContent>
        </Card>
      </div>
      <div className="rankings">
        <Card className="panel" data-metric="tokens">
          <CardHeader>
            <CardTitle>
              <h2>
                <Cpu />
                Token usage
              </h2>
            </CardTitle>
            <CardDescription>
              Cached input and reasoning are already included in the totals.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Measures
              rows={[
                ["Total tokens", t.input + t.output],
                ["Model requests", t.requests],
                ["Input tokens", t.input],
                ["From cache", t.cached],
                ["Cache hit rate", percent(t.cached, t.input)],
                ["Uncached input", t.input - t.cached - t.written],
                ["Output tokens", t.output],
                ["Reasoning tokens", t.reasoning],
              ]}
            />
          </CardContent>
        </Card>
        <Card className="panel" data-metric="tools">
          <CardHeader>
            <CardTitle>
              <h2>
                <GitBranch />
                Execution
              </h2>
            </CardTitle>
            <CardDescription>
              Exit rates use only runs with recorded exit codes. A nonzero exit
              can mean a search found no matches.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Measures
              rows={[
                ["Turns started", s.turns],
                ["Main turns", s.turns - s.agentTurns],
                ["Subagent turns", s.agentTurns],
                ["Agents launched", s.tools.spawn_agent?.count ?? 0],
                ["Shell runs", run?.count ?? 0],
                ["Zero exit", run ? run.measured - run.failed : 0],
                ["Nonzero exit", run?.failed ?? 0],
                ...(run && run.count > run.measured
                  ? [
                      ["Exit code unavailable", run.count - run.measured] as [
                        string,
                        number,
                      ],
                    ]
                  : []),
                [
                  "Zero exit rate",
                  run?.measured
                    ? percent(run.measured - run.failed, run.measured)
                    : "—",
                ],
              ]}
            />
          </CardContent>
        </Card>
        <Card className="panel" data-metric="changes">
          <CardHeader>
            <CardTitle>
              <h2>
                <FileDiff />
                File changes
              </h2>
            </CardTitle>
            <CardDescription>
              Successful patches only. A file edited twice contributes two
              changes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Measures
              rows={[
                ["Changes", edits],
                ["Added", c.add],
                ["Updated", c.update],
                ["Deleted", c.delete],
                ["Lines added", c.insertions],
                ["Lines removed", c.removals],
              ]}
            />
            <div className="file-type-bar" aria-hidden>
              {languages.map(([name, n], i) => (
                <i
                  key={name}
                  style={{
                    width: (n / edits) * 100 + "%",
                    background: "var(--series-" + ((i % 6) + 1) + ")",
                  }}
                />
              ))}
            </div>
            <div className="file-types">
              {languages.map(([name, n], i) => (
                <span key={name}>
                  <i
                    style={{
                      background: "var(--series-" + ((i % 6) + 1) + ")",
                    }}
                  />
                  {name} <b>{n}</b>
                </span>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
