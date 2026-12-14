"use client"

import { useEffect, useState } from "react"
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  CircleHelp,
  Clock,
  Layers,
  MessagesSquare,
  Search,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { Kbd } from "@/components/ui/kbd"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { TabsList, TabsTrigger } from "@/components/ui/tabs"
import { dates, sections, type Period, type Section } from "@/data/catalog"
import {
  data,
  directories,
  generatedAt,
  generatedLabel,
  label,
  number,
  ranked,
} from "@/data/report"
import { Mark, Sky } from "./illustrations"

export const icons = {
  commands: Terminal,
  tools: Wrench,
  overview: Layers,
  usage: BookOpen,
}

interface SearchProps {
  period: Period
  go: (s: Section) => void
  inspect: (name: string) => void
}
function Find({ period, go, inspect }: SearchProps) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const keyboard = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() !== "k" || e.shiftKey || e.altKey) return
      } else if (
        e.key !== "/" ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return
      if (document.querySelector('[role="dialog"][data-open]') && !open) return
      e.preventDefault()
      setOpen((current) => !current)
    }
    document.addEventListener("keydown", keyboard)
    return () => document.removeEventListener("keydown", keyboard)
  }, [open])
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            className="search-trigger"
            variant="outline"
            aria-label="Search report"
            aria-keyshortcuts="Meta+k Control+k /"
          />
        }
      >
        <Search data-icon="inline-start" />
        <span>Search</span>
        <Kbd aria-hidden data-shortcut="⌘ K" />
      </DialogTrigger>
      <DialogContent
        className="finder"
        initialFocus="input"
        showCloseButton={false}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>Search report</DialogTitle>
          <DialogDescription>
            Search sections, commands and tools in the selected date range.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <Command
            aria-label="Find report data"
            filter="contains"
            autoHighlight
            loop
            onAction={(value) => {
              setOpen(false)
              if (Object.hasOwn(sections, value)) go(value as Section)
              else inspect(value)
            }}
          >
            <CommandInput
              placeholder="Find a command or tool…"
              aria-label="Find a command or tool"
            />
            <CommandEmpty>No matches in this date range.</CommandEmpty>
            <CommandList>
              <CommandGroup heading="Sections">
                {(Object.keys(sections) as Section[]).map((key) => {
                  const Icon = icons[key]
                  return (
                    <CommandItem
                      key={key}
                      value={key}
                      keywords={
                        key === "usage"
                          ? [
                              "tokens",
                              "edits",
                              "files",
                              "latency",
                              "cache",
                              "turns",
                              "cost",
                              "price",
                              "pricing",
                              "dollars",
                              "spend",
                              "$",
                            ]
                          : []
                      }
                    >
                      <Icon />
                      {sections[key]}
                      <ArrowRight />
                    </CommandItem>
                  )
                })}
              </CommandGroup>
              {directories.map((kind) => {
                const Icon = icons[kind]
                return (
                  <CommandGroup key={kind} heading={sections[kind]}>
                    {ranked(period, kind).map((row) => (
                      <CommandItem
                        key={row.id}
                        value={row.id}
                        keywords={[
                          row.name,
                          row.group,
                          ...(kind === "commands"
                            ? Object.keys(data[period].actions).filter((a) =>
                                a.startsWith(row.name + " ")
                              )
                            : []),
                        ]}
                      >
                        <Icon />
                        {label(row.name)}{" "}
                        <span className="match-count">{number(row.count)}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )
              })}
            </CommandList>
            <div className="key-help">
              <span>
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>Navigate
              </span>
              <span>
                <Kbd>↵</Kbd>Open
              </span>
              <span>
                <Kbd>Esc</Kbd>Close
              </span>
            </div>
          </Command>
        )}
      </DialogContent>
    </Dialog>
  )
}

function About({ footer = false }: { footer?: boolean }) {
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            aria-label={footer ? "Data & methodology" : "About this report"}
            className={footer ? "method-link" : "about-trigger"}
          />
        }
      >
        {footer ? (
          <>
            <ShieldCheck data-icon="inline-start" />
            Data &amp; methodology
          </>
        ) : (
          <>
            <CircleHelp data-icon="inline-start" />
            About
          </>
        )}
      </DialogTrigger>
      <DialogContent className="info-dialog" initialFocus="content">
        <DialogHeader>
          <DialogTitle>About this report</DialogTitle>
          <DialogDescription>
            Dec 11–13, 2026 · Astra 6.3 · Weekend snapshot
          </DialogDescription>
        </DialogHeader>
        <section className="prose" aria-label="Methodology" tabIndex={0}>
          <h3>What’s included</h3>
          <p>
            The report combines active and archived Codex chats with Pi CLI
            sessions for <code>gpt-6.3-astra</code>. Chats with or without a
            project qualify. Each conversation counts once per selected period,
            even if it spans multiple days or models.
          </p>
          <h3>How activity is counted</h3>
          <p>
            Each recorded shell run is one tool call. A pipeline like{" "}
            <code>git diff | head</code> contains two commands. Counts describe
            the shell syntax, including conditional branches, and don’t prove
            that every step ran. Commands share the exit status of their shell
            run.
          </p>
          <p>
            Shared shell runs show up to three programs that appeared alongside
            the selected command in at least three runs. Each pair counts once
            per run.
          </p>
          <p>
            Tool calls include recorded results and direct agent interactions.
            In Pi CLI, each user message starts a turn. Only matching model
            responses and their tool results count. Nested tools count once. Pi
            shell runs appear under <code>exec_command</code> and are excluded
            from exit rates because Pi omits exit codes.
          </p>
          <p>
            Charts use hourly buckets in New York time. Turns are counted when
            they start and tool results when recorded. The report ends at
            collection time or the end of Sunday, whichever comes first.
          </p>
          <h3>How cost is estimated</h3>
          <p>
            Usage shows the equivalent cost at OpenAI’s Standard API rates.
            Cache reads and writes are separated from regular input. Output
            includes reasoning once. Actual account charges can differ.
          </p>
          <h3>What stays private</h3>
          <p>
            Transcripts are processed offline. The report publishes totals,
            approved labels (including programs and subcommands) and a
            generation timestamp. Prompts, responses, free-form arguments, file
            paths, identifiers and account or device details stay local. Program
            names and hourly counts can suggest a platform or work schedule.
          </p>
        </section>
      </DialogContent>
    </Dialog>
  )
}

export function Header({ go, period, inspect }: SearchProps) {
  return (
    <header className="masthead">
      <div className="wrap nav-wrap">
        <Button
          variant="ghost"
          className="brand"
          onClick={() => go("overview")}
          aria-label="Flightlog home"
        >
          <Mark />
          Flightlog
        </Button>
        <TabsList aria-label="Report sections" variant="line" className="nav">
          {Object.entries(sections).map(([key, name]) => (
            <TabsTrigger key={key} value={key}>
              {name}
            </TabsTrigger>
          ))}
        </TabsList>
        <div className="utilities">
          <Find go={go} period={period} inspect={inspect} />
          <Separator orientation="vertical" />
          <About />
        </div>
      </div>
    </header>
  )
}

const periods = Object.entries(dates).map(([value, name]) => ({
  value,
  label: name,
}))
export function RangePicker({
  period,
  onChange,
}: {
  period: Period
  onChange: (day: Period) => void
}) {
  return (
    <Select
      items={periods}
      value={period}
      onValueChange={(value) => {
        if (typeof value === "string") onChange(value as Period)
      }}
    >
      <SelectTrigger aria-label="Report date range" className="range-picker">
        <CalendarDays />
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        align="start"
        alignItemWithTrigger={false}
        className="range-menu"
      >
        <SelectGroup>
          {periods.map((p) => (
            <SelectItem key={p.value} value={p.value}>
              {p.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

export function Hero({
  period,
  select,
  view,
}: {
  period: Period
  select: (day: Period) => void
  view: Section
}) {
  const overview = view === "overview"
  return (
    <div className={overview ? "hero" : "hero inner"}>
      <Sky />
      <div className="wrap hero-copy">
        <div className="eyebrow">
          <span className="slashes" aria-hidden>
            <i />
            <i />
            <i />
          </span>
          {overview ? "Weekend report" : "Astra 6.3"}
        </div>
        <h1>
          {overview ? (
            <>
              Astra <span>6.3</span>
            </>
          ) : (
            sections[view]
          )}
        </h1>
        <div className="breadcrumbs">
          <RangePicker period={period} onChange={select} />
          <Separator orientation="vertical" />
          <span>
            <MessagesSquare />
            {number(data[period].sessions)} conversations
          </span>
        </div>
      </div>
    </div>
  )
}

export function Footer() {
  return (
    <footer className="wrap footer">
      <div>
        <Clock />
        <span>
          Generated{" "}
          <time dateTime={generatedAt.toISOString()}>{generatedLabel}</time>
        </span>
      </div>
      <About footer />
    </footer>
  )
}
