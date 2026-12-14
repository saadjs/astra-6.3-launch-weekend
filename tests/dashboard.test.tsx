// @vitest-environment jsdom
import { useState } from "react"
import { render, screen } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { expect, test } from "vitest"
import { Dashboard } from "@/components/report/dashboard"
import { data, formatGeneratedAt, number, type Filters } from "@/data/report"

test("the footer uses New York's local date and observes daylight saving time", () => {
  expect(formatGeneratedAt(new Date("2026-12-14T00:37:19Z"))).toBe(
    "Dec 13, 2026 · 7:37:19 PM EST"
  )
  expect(formatGeneratedAt(new Date("2026-07-14T00:37:19Z"))).toBe(
    "Jul 13, 2026 · 8:37:19 PM EDT"
  )
})

function TestReport() {
  const [filters, setFilters] = useState<Filters>({})
  return (
    <Dashboard
      filters={filters}
      onChange={(update) =>
        setFilters((current) => ({ ...current, ...update }))
      }
    />
  )
}

const agent = createAgent()

test("all controls are named and the UI SDK bridge can operate the report", async () => {
  render(<TestReport />)
  const entries = agent
    .snapshot()
    .filter((c) => !c.offPage && c.component !== "more")

  for (const entry of entries) {
    if (entry.component === "closed") expect(entry.closed).toBeTruthy()
    else expect(entry.label, entry.component + " has no name").toBeTruthy()
  }
  expect(entries.map((c) => c.label)).toEqual(
    expect.arrayContaining([
      "Search report",
      "Report date range",
      "About this report",
      "Activity metric",
      "Explore hourly activity",
      "View all tools",
    ])
  )
  const range = entries.find((c) => c.label === "Report date range")
  const saturday = range?.items?.find((i) => i.label.includes("Sat"))
  expect(saturday).toBeDefined()
  const change = await agent.act({
    steps: [
      { ref: "Report date range", action: "setValue", args: [saturday?.label] },
    ],
  })
  expect(change.ok, change.error?.message).toBe(true)
  expect(
    screen.getByText(number(data.saturday.sessions) + " conversations")
  ).toBeTruthy()
  const view = await agent.act({
    steps: [{ ref: "View all tools", action: "press" }],
  })
  expect(view.ok, view.error?.message).toBe(true)
  expect(screen.getByRole("heading", { level: 1 }).textContent).toEqual("Tools")
  const search = await agent.act({
    steps: [{ ref: "Filter tools", action: "setValue", args: ["apply_patch"] }],
  })
  expect(search.ok, search.error?.message).toBe(true)
  expect(
    screen.getByRole("button", { name: "Inspect apply_patch" })
  ).toBeTruthy()
  expect(
    screen.queryByRole("button", { name: "Inspect exec_command" })
  ).toBeNull()
})
