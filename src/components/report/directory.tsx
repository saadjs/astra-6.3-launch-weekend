"use client"

import { useEffect, useRef, useState } from "react"
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  ListFilter,
  Search,
  SearchX,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Empty,
  EmptyTitle,
  EmptyHeader,
  EmptyContent,
  EmptyMedia,
} from "@/components/ui/empty"
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupButton,
} from "@/components/ui/input-group"
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectValue,
  SelectItem,
  SelectGroup,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableRow,
  TableCell,
  TableHead,
  TableHeader,
} from "@/components/ui/table"
import { dates, days, type Directory, type Period } from "@/data/catalog"
import {
  data,
  label,
  number,
  percent,
  ranked,
  total,
  type Entry,
} from "@/data/report"
import { icons } from "./controls"

const unit = { commands: "occurrences", tools: "calls" }
const singular = { commands: "Command", tools: "Tool" }
const notes = {
  commands:
    "Program names from shell runs, including pipes and chained steps. Select a name for its breakdown.",
  tools:
    "Recorded tool results and direct agent actions. Calls to private services are grouped under connectors.",
}

type SortKey = "name" | "count" | "sessions" | "turns"
const limit = 15

export function DirectoryTable({
  kind,
  period,
  inspect,
  group,
  setGroup,
}: {
  kind: Directory
  period: Period
  inspect: (key: string) => void
  group: string
  setGroup: (group: string) => void
}) {
  const [query, setQuery] = useState("")
  const table = useRef<HTMLTableElement>(null)
  const [sort, setSort] = useState<SortKey>("count")
  const [reverse, setReverse] = useState(true)
  const [requestedPage, setPage] = useState(0)
  useEffect(() => {
    setPage(0)
  }, [period, group])
  useEffect(() => {
    if (sort !== "turns" && sort !== "sessions") return
    const hidden = window.matchMedia(
      sort === "turns" ? "(max-width: 900px)" : "(max-width: 760px)"
    )
    const resetHiddenSort = () => {
      if (!hidden.matches) return
      setSort("count")
      setReverse(true)
      setPage(0)
    }
    resetHiddenSort()
    hidden.addEventListener("change", resetHiddenSort)
    return () => hidden.removeEventListener("change", resetHiddenSort)
  }, [sort])
  const rows = ranked(period, kind)
  const groups = ["All", ...new Set(rows.map((r) => r.group))]
  const options = groups.map((value) => ({
    value,
    label: value === "All" ? "All categories" : value,
  }))
  const q = query.trim().toLowerCase()
  const filtered = rows
    .filter(
      (r) =>
        (group === "All" || r.group === group) &&
        (r.name.toLowerCase().includes(q) ||
          r.group.toLowerCase().includes(q) ||
          (kind === "commands" &&
            Object.keys(data[period].actions).some(
              (a) => a.startsWith(r.name + " ") && a.includes(q)
            )))
    )
    .sort((a, b) => {
      const n =
        sort === "name" ? a.name.localeCompare(b.name, "en") : a[sort] - b[sort]
      return (
        (reverse ? -n : n) ||
        b.count - a.count ||
        a.name.localeCompare(b.name, "en")
      )
    })
  const count = total(data[period], kind)
  const visibleCount = filtered.reduce((sum, r) => sum + r.count, 0)
  const Icon = icons[kind]
  const headings: [SortKey, string][] = [
    ["name", singular[kind]],
    ["count", unit[kind]],
    ["sessions", "Conversations"],
    ["turns", "Turns"],
  ]
  const page = Math.max(
    0,
    Math.min(requestedPage, Math.ceil(filtered.length / limit) - 1)
  )
  const begin = page * limit
  const shown = filtered.slice(begin, begin + limit)
  function changePage(index: number) {
    setPage(index)
    table.current?.focus({ preventScroll: true })
    if (table.current && table.current.getBoundingClientRect().top < 0)
      table.current.scrollIntoView({ block: "start" })
  }
  return (
    <Card className="panel directory" data-metric={kind}>
      <CardHeader>
        <div className="dir-intro">
          <CardTitle>
            <h2>
              <Icon />
              {visibleCount === count
                ? number(count)
                : number(visibleCount) + " of " + number(count)}{" "}
              {unit[kind]}
            </h2>
          </CardTitle>
          <p>{notes[kind]}</p>
        </div>
        <div className="dir-controls">
          <InputGroup>
            <InputGroupInput
              aria-label={"Filter " + kind}
              placeholder={"Filter " + kind + "…"}
              value={query}
              onValueChange={(value) => {
                setQuery(value)
                setPage(0)
              }}
            />
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            {query && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery("")
                    setPage(0)
                  }}
                >
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <Select
            items={options}
            value={group}
            onValueChange={(v) => {
              if (typeof v === "string") {
                setGroup(v)
                setPage(0)
              }
            }}
          >
            <SelectTrigger aria-label="Category">
              <ListFilter />
              <SelectValue />
            </SelectTrigger>
            <SelectContent
              className="category-menu"
              align="end"
              alignItemWithTrigger={false}
            >
              <SelectGroup>
                {options.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent>
        <Table aria-label={"Ranked " + kind} ref={table} tabIndex={-1}>
          <TableHeader>
            <TableRow>
              {headings.map(([key, name]) => {
                const Sort =
                  sort === key ? (reverse ? ArrowDown : ArrowUp) : ArrowUpDown
                return (
                  <TableHead
                    key={key}
                    data-column={key}
                    aria-sort={
                      sort === key
                        ? reverse
                          ? "descending"
                          : "ascending"
                        : "none"
                    }
                  >
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setReverse(key === sort ? !reverse : key !== "name")
                        setSort(key)
                        setPage(0)
                      }}
                    >
                      {name}
                      <Sort data-icon="inline-end" />
                    </Button>
                  </TableHead>
                )
              })}
              <TableHead data-column="share">Share</TableHead>
              <TableHead data-column="action">
                <span className="sr-only">Details</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((row) => (
              <TableRow key={row.id} onClick={() => inspect(row.id)}>
                <TableCell data-column="name">
                  <Button
                    variant="ghost"
                    className="name-link"
                    aria-label={"Inspect " + row.name}
                    onClick={(e) => {
                      e.stopPropagation()
                      inspect(row.id)
                    }}
                  >
                    <span>
                      {label(row.name)
                        .split("_")
                        .map((part, i) => (
                          <span key={part + i}>
                            {i > 0 && (
                              <>
                                _<wbr />
                              </>
                            )}
                            {part}
                          </span>
                        ))}
                    </span>
                  </Button>
                  {row.name !== "other" && (
                    <Badge variant="secondary">{row.group}</Badge>
                  )}
                </TableCell>
                <TableCell data-column="count">{number(row.count)}</TableCell>
                <TableCell data-column="sessions">{row.sessions}</TableCell>
                <TableCell data-column="turns">{row.turns}</TableCell>
                <TableCell data-column="share">
                  <div>
                    <span className="bar">
                      <i style={{ width: (row.count / count) * 100 + "%" }} />
                    </span>
                    {percent(row.count, count)}
                  </div>
                </TableCell>
                <TableCell data-column="action">
                  <ArrowUpRight />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!shown.length && (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <SearchX />
              </EmptyMedia>
              <EmptyTitle>No matching {kind}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="outline"
                onClick={() => {
                  setGroup("All")
                  setQuery("")
                  setPage(0)
                }}
              >
                Clear filters
              </Button>
            </EmptyContent>
          </Empty>
        )}
      </CardContent>
      <CardFooter>
        <span aria-live="polite">
          {filtered.length
            ? `${begin + 1}–${begin + shown.length} of ${filtered.length}`
            : "0 results"}
        </span>
        {filtered.length > limit && (
          <div>
            <Button
              variant="outline"
              size="sm"
              disabled={!page}
              onClick={() => changePage(page - 1)}
            >
              <ChevronLeft data-icon="inline-start" />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={begin + limit >= filtered.length}
              onClick={() => changePage(page + 1)}
            >
              Next
              <ChevronRight data-icon="inline-end" />
            </Button>
          </div>
        )}
      </CardFooter>
    </Card>
  )
}

function DayBars({ row, period }: { row: Entry; period: Period }) {
  const values = days.map((day) => data[day][row.kind][row.name]?.count ?? 0)
  const largest = Math.max(...values, 1)
  return (
    <div className="day-bars">
      <h3>Across the weekend</h3>
      {days.map((key, i) => (
        <div key={key} data-muted={period !== "weekend" && period !== key}>
          {dates[key]}
          <span className="bar">
            <i style={{ width: ((values[i] ?? 0) / largest) * 100 + "%" }} />
          </span>
          <b>{number(values[i] ?? 0)}</b>
        </div>
      ))}
    </div>
  )
}

export function Detail({
  row,
  period,
  inspect,
  close,
}: {
  row: Entry
  period: Period
  inspect: (key: string) => void
  close: () => void
}) {
  const { kind, name, failed, measured, count, description } = row
  const Icon = icons[kind]
  const summary = data[period]
  const pairs =
    kind === "commands" ? Object.entries(summary.pairs[name] ?? {}) : []
  const body = useRef<HTMLElement>(null)
  const previous = useRef(row.id)
  useEffect(() => {
    if (previous.current === row.id || !body.current) return
    previous.current = row.id
    body.current.scrollTop = 0
    body.current.focus({ preventScroll: true })
  }, [row.id])
  const actions =
    kind === "commands"
      ? Object.entries(summary.actions)
          .filter(([key]) => key.startsWith(name + " "))
          .sort((a, b) => b[1] - a[1])
      : []
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        initialFocus="content"
        className="detail"
        data-metric={kind}
      >
        <DialogHeader>
          <span className="kind">
            <Icon /> {singular[kind]} · {row.group}
          </span>
          <DialogTitle aria-live="polite">{label(name)}</DialogTitle>
        </DialogHeader>
        <section
          ref={body}
          className="detail-body"
          aria-label={label(name) + " activity"}
          tabIndex={0}
        >
          <DialogDescription>
            {description ||
              (name === "other"
                ? "Programs outside the public catalog. Individual names are withheld."
                : `${label(name)} made up ${percent(count, total(summary, kind))} of all command occurrences in the selected period.`)}
          </DialogDescription>
          <div>
            <h3>{dates[period]}</h3>
            <dl className="detail-counts">
              <div>
                <dt>{unit[kind]}</dt>
                <dd>{number(count)}</dd>
              </div>
              <div>
                <dt>Conversations</dt>
                <dd>{number(row.sessions)}</dd>
              </div>
              <div>
                <dt>Turns</dt>
                <dd>{number(row.turns)}</dd>
              </div>
            </dl>
          </div>
          <DayBars period={period} row={row} />
          {!!pairs.length && (
            <div className="pairings">
              <h3>Shared shell runs</h3>
              <div>
                {pairs.map(([program, n]) => (
                  <Button
                    key={program}
                    variant="outline"
                    size="sm"
                    onClick={() => inspect("commands." + program)}
                    aria-label={`Inspect ${program} ${number(n)} shared shell runs`}
                  >
                    <code>{program}</code> <span>{number(n)}</span>
                    <ArrowUpRight data-icon="inline-end" />
                  </Button>
                ))}
              </div>
            </div>
          )}
          {measured > 0 && (
            <div className="outcome">
              <h3>
                {kind === "commands"
                  ? "Parent shell outcome"
                  : "Recorded outcomes"}
              </h3>
              {kind === "commands" ? (
                <p>
                  {number(measured - failed)} of {number(measured)} occurrences
                  were in runs with a zero exit. One exit status covers the
                  whole run.
                </p>
              ) : name === "exec_command" ? (
                <p>
                  {number(measured - failed)} zero exits · {number(failed)}{" "}
                  nonzero exits · {number(count - measured)} without an exit
                  code
                </p>
              ) : (
                <p>
                  {number(measured - failed)} completed · {number(failed)}{" "}
                  failed · {percent(measured - failed, measured)} completion
                  rate
                </p>
              )}
            </div>
          )}
          {!!actions.length && (
            <div className="actions">
              <h3>Recognized subcommands</h3>
              {actions.map(([key, n]) => (
                <div key={key}>
                  <code>{key}</code>
                  <b>{number(n)}</b>
                </div>
              ))}
            </div>
          )}
        </section>
      </DialogContent>
    </Dialog>
  )
}
