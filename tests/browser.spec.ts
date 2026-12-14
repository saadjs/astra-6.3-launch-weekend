import { test, expect, type Page } from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"
import {
  activity,
  data,
  fullTime,
  generatedAt,
  generatedLabel,
  number,
  total,
} from "../src/data/report"
import { costNanoUsd, dollars, money, pricingSource } from "../src/data/pricing"
import { siteUrl } from "../src/lib/site"

async function home(page: Page, query = "") {
  await page.goto("/" + query, { waitUntil: "networkidle" })
  await expect(page.getByRole("main")).toBeVisible()
}

test("renders aggregate totals without hydration errors, external requests or download links", async ({
  page,
  baseURL,
}) => {
  const issues: string[] = []
  page.on("pageerror", (err) => issues.push(err.message))
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning")
      issues.push(msg.text())
  })
  page.on("request", (request) => {
    if (
      !request.url().startsWith(baseURL + "/") &&
      !request.url().startsWith("data:")
    )
      issues.push(request.url())
  })
  const response = await page.goto("/", { waitUntil: "networkidle" })
  expect(response?.status()).toBe(200)
  expect(response?.headers()["cache-control"]).toContain("no-transform")
  expect(response?.headers()["cache-control"]).toContain("no-cache")
  expect(await response?.text()).toContain("Astra")
  await expect(
    page.getByRole("heading", { name: "Astra 6.3", level: 1 })
  ).toBeVisible()
  await expect(
    page.getByText(number(data.weekend.sessions) + " conversations")
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: /Chart commands/ })
  ).toContainText(number(total(data.weekend, "commands")))
  const time = page.getByRole("contentinfo").locator("time")
  await expect(time).toBeVisible()
  await expect(time).toHaveAttribute("datetime", generatedAt.toISOString())
  await expect(time).toHaveText(generatedLabel)
  await expect(page.locator("a[download]")).toHaveCount(0)
  await expect(
    page.getByRole("button", { name: /download|export/i })
  ).toHaveCount(0)
  await expect(page.getByRole("tab")).toHaveText([
    "Overview",
    "Commands",
    "Tools",
    "Usage",
  ])
  await expect(page.locator(".totals button")).toHaveCount(5)
  await expect(page.locator(".ranking")).toHaveCount(2)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    siteUrl
  )
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    siteUrl + "dawn.webp"
  )
  expect(issues).toEqual([])
})

test("outdated report links keep valid date filters and fall back to the overview", async ({
  page,
}) => {
  await home(page, "?view=skills&day=saturday&entry=skills.shadcn")
  await expect(
    page.getByRole("heading", { name: "Astra 6.3", level: 1 })
  ).toBeVisible()
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute(
    "aria-selected",
    "true"
  )
  await expect(
    page.getByRole("combobox", { name: "Report date range" })
  ).toContainText("Sat, Dec 12")
  await expect(page.getByRole("dialog")).toHaveCount(0)
  expect(new URL(page.url()).search).toBe("?day=saturday")
  await home(page, "?day=invalid&view=unknown&entry=123")
  await expect(page.getByRole("heading", { name: "Tool mix" })).toBeVisible()
  expect(new URL(page.url()).search).toBe("")
})

test("keeps report files and collector scripts off the public web root", async ({
  request,
}) => {
  for (const path of [
    "/src/data/weekend.json",
    "/weekend.json",
    "/scripts/collect.ts",
    "/api/export",
  ]) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(404)
  }
})

test("follows related programs and keeps the dialog controls reachable", async ({
  page,
}) => {
  await home(page, "?entry=commands.git")
  const related = page.getByRole("button", {
    name: /Inspect cat .* shared shell runs/,
  })
  await expect(related).toBeVisible()
  await related.click()
  await expect(
    page.getByRole("dialog", { name: "cat", exact: true })
  ).toBeVisible()
  await expect(page).toHaveURL(/entry=commands.cat/)
  const body = page.getByRole("region", { name: "cat activity" })
  await expect(body).toBeFocused()
  await body.press("End")
  const close = page.getByRole("button", { name: "Close", exact: true })
  await expect(close).toBeInViewport()
  await close.click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("drills down by date and tool category, then returns to the overview", async ({
  page,
}) => {
  await home(page)
  await page.getByRole("combobox", { name: "Report date range" }).click()
  await page.getByRole("option", { name: "Sat, Dec 12" }).click()
  await expect(page).toHaveURL(/day=saturday/)
  await expect(
    page.getByText(number(data.saturday.sessions) + " conversations")
  ).toBeVisible()
  await page.getByRole("button", { name: /View Shell/ }).click()
  await expect(page.getByRole("tab", { name: "Tools" })).toHaveAttribute(
    "aria-selected",
    "true"
  )
  await expect(page.getByRole("combobox", { name: "Category" })).toContainText(
    "Shell"
  )
  await page.reload({ waitUntil: "networkidle" })
  await expect(page.getByRole("combobox", { name: "Category" })).toContainText(
    "Shell"
  )
  await expect(page.getByRole("table").getByRole("row")).toHaveCount(2)
  await page.getByRole("button", { name: "Inspect exec_command" }).click()
  await expect(page.getByRole("dialog")).toContainText("Recorded outcomes")
  await page.getByRole("button", { name: "Close", exact: true }).click()
  await page.getByRole("tab", { name: "Overview" }).click()
  await expect(page.getByRole("heading", { name: "Tool mix" })).toBeVisible()
  await expect(page.getByRole("combobox")).toContainText("Sat, Dec 12")
})

test("finds public subcommands and restores focus after dialogs", async ({
  page,
  isMobile,
}) => {
  await home(page)
  const trigger = page.getByRole("button", { name: "Search report" })
  if (isMobile) await trigger.tap()
  else {
    await trigger.focus()
    await page.keyboard.press("Control+k")
  }
  const input = page.getByPlaceholder("Find a command or tool…")
  await expect(input).toBeFocused()
  await input.fill("git diff")
  await input.press("Enter")
  const details = page.getByRole("dialog").and(page.locator("[data-open]"))
  await expect(details).toContainText("Recognized subcommands")
  await expect(details).toContainText("git diff")
  await expect(page).toHaveURL(/entry=commands.git/)
  await page.keyboard.press("Escape")
  await expect(details).toHaveCount(0)
  if (!isMobile) await expect(trigger).toBeFocused()
  await page.getByRole("button", { name: "About this report" }).click()
  await expect(details).toContainText("What stays private")
  await expect(
    details.getByRole("button", { name: /download|export/i })
  ).toHaveCount(0)
  await details.getByRole("button", { name: "Close" }).click()
  await expect(details).toHaveCount(0)
})

test("reprices the dashboard, chart and detailed costs as the date changes", async ({
  page,
}) => {
  await home(page)
  const price = (day: "weekend" | "saturday") => {
    const t = data[day].tokens
    return money(dollars(costNanoUsd(t, t.long)))
  }
  const card = page.getByRole("button", { name: /Chart est. cost/ })
  await expect(card).toContainText(price("weekend"))
  await card.click()
  await expect(
    page.getByRole("button", { name: "Cost breakdown" })
  ).toBeVisible()
  await page.getByRole("combobox", { name: "Report date range" }).click()
  await page.getByRole("option", { name: "Sat, Dec 12" }).click()
  await expect(card).toContainText(price("saturday"))
  await page.getByRole("button", { name: "Cost breakdown" }).click()
  await expect(page.locator(".price-total")).toHaveText(price("saturday"))
  await expect(
    page.getByRole("link", { name: "OpenAI pricing" })
  ).toHaveAttribute("href", pricingSource)
  const table = page.getByRole("table", { name: /Estimated token costs/ })
  await expect(table.getByRole("row")).toHaveCount(5)
  await expect(
    table.getByRole("row").filter({ hasText: "Cached input" }).last()
  ).toContainText(number(data.saturday.tokens.cached))
  await page.goBack()
  await expect(card).toContainText(price("saturday"))
})

test("sorts, paginates and searches without including typed text in a URL", async ({
  page,
}) => {
  await home(page, "?view=commands")
  const table = page.getByRole("table")
  await table.getByRole("button", { name: "Command", exact: true }).click()
  await expect(
    page.getByRole("columnheader", { name: "Command", exact: true })
  ).toHaveAttribute("aria-sort", "ascending")
  await page.getByRole("button", { name: "Next" }).click()
  await expect(page.getByText(/^16–30 of/)).toBeVisible()
  await page.getByRole("button", { name: "Previous" }).click()
  await expect(page.getByText(/^1–15 of/)).toBeVisible()
  await page.getByRole("button", { name: "Next" }).click()
  await page.getByRole("combobox", { name: "Report date range" }).click()
  await page.getByRole("option", { name: "Fri, Dec 11" }).click()
  await expect(page.getByText(/^1–15 of/)).toBeVisible()
  await expect(
    table.getByRole("columnheader", { name: "Command", exact: true })
  ).toHaveAttribute("aria-sort", "ascending")
  const input = page.getByRole("textbox", { name: "Filter commands" })
  await input.fill("unmatched-search")
  await expect(page.getByText("No matching commands")).toBeVisible()
  expect(page.url()).not.toContain("unmatched")
  await page.getByRole("button", { name: "Clear filters" }).click()
  await expect(input).toHaveValue("")
  await input.fill("git diff")
  await page.getByRole("combobox", { name: "Report date range" }).click()
  await page.getByRole("option", { name: "Sat, Dec 12" }).click()
  await expect(input).toHaveValue("git diff")
  expect(page.url()).not.toContain("diff")
  await expect(table.getByRole("row")).toHaveCount(2)
  await table.getByRole("button", { name: "Inspect git", exact: true }).click()
  await expect(page.getByRole("dialog")).toContainText("Across the weekend")
  await page.reload({ waitUntil: "networkidle" })
  await expect(page.getByRole("dialog")).toContainText("git status")
})

test("keeps the active sort visible when columns collapse", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 860 })
  await home(page, "?view=commands")
  const table = page.getByRole("table")
  for (const [name, width] of [
    ["Turns", 850],
    ["Conversations", 390],
  ] as const) {
    const heading = table.getByRole("columnheader", { name, exact: true })
    await heading.getByRole("button").click()
    await expect(heading).toHaveAttribute("aria-sort", "descending")
    await page.setViewportSize({ width, height: 860 })
    await expect(heading).toBeHidden()
    await expect(
      table.getByRole("columnheader", { name: /occurrences/i })
    ).toHaveAttribute("aria-sort", "descending")
  }
})

test("selects metrics and supports arrow keys on the activity chart", async ({
  page,
  isMobile,
}) => {
  await home(page)
  await page.getByRole("button", { name: "Show bar chart" }).click()
  await expect(
    page.getByRole("button", { name: "Show area chart" })
  ).toBeVisible()
  await page.getByRole("button", { name: /Chart turns/ }).click()
  await expect(page.getByText("Turns per hour")).toBeVisible()
  await page.getByRole("button", { name: "Tokens", exact: true }).click()
  await expect(page.getByText("Tokens per hour")).toBeVisible()
  const slider = page.getByRole("slider", { name: "Explore hourly activity" })
  if (isMobile) {
    const plot = page.locator(".plot")
    const width = await plot.evaluate((el) => el.getBoundingClientRect().width)
    const hours = activity("weekend")
    const first = Math.floor(hours.length / 2)
    for (const i of [first, first + 1, first + 2, first + 1]) {
      const x = ((i + 0.5) * width) / hours.length
      await plot.tap({ position: { x, y: 60 } })
      await expect(slider).toHaveValue(String(i))
      await expect(page.locator(".readout strong")).toHaveText(
        fullTime(hours[i]!.index) + " ET"
      )
    }
  } else {
    await slider.focus()
    await slider.press("Home")
    await expect(slider).toHaveValue("0")
    await expect(page.locator(".readout")).toBeVisible()
    await slider.press("Escape")
    await expect(page.locator(".readout")).toBeHidden()
    await expect(slider).toBeFocused()
    await slider.press("ArrowRight")
    await expect(slider).toHaveValue("1")
  }
  await expect(page.locator(".readout")).toBeVisible()
  await page.getByRole("tab", { name: "Usage" }).click()
  await expect(page.getByText("Cache hit rate")).toBeVisible()
  await expect(
    page.getByText(
      number(data.weekend.tokens.input + data.weekend.tokens.output),
      { exact: true }
    )
  ).toBeVisible()
})

test("navigates with tabs and filters the tools directory", async ({
  page,
  isMobile,
}) => {
  await home(page)
  const overview = page.getByRole("tab", { name: "Overview" })
  if (!isMobile) {
    await overview.focus()
    await overview.press("ArrowRight")
    await expect(page.getByRole("tab", { name: "Commands" })).toBeFocused()
    await page.keyboard.press("ArrowLeft")
    await expect(overview).toBeFocused()
  }
  await page.getByRole("button", { name: "View all tools" }).click()
  await page.getByRole("textbox", { name: "Filter tools" }).fill("apply_patch")
  await page.getByRole("button", { name: "Inspect apply_patch" }).click()
  await expect(page.getByRole("dialog")).toContainText("File edits")
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Clear search" }).click()
  await expect(
    page.getByRole("button", { name: "Inspect exec_command" })
  ).toBeVisible()
})

test("no clipped controls or horizontal overflow across breakpoints", async ({
  page,
  isMobile,
}) => {
  test.setTimeout(60_000)
  const widths = isMobile
    ? [320, 360, 375, 390, 430, 768]
    : [
        320, 360, 390, 430, 600, 625, 720, 768, 820, 910, 1024, 1100, 1280,
        1440, 1920,
      ]
  for (const query of [
    "",
    "?view=tools",
    "?view=usage",
    "?view=commands",
    "?entry=commands.git",
  ]) {
    await home(page, query)
    for (const width of widths) {
      await page.setViewportSize({ width, height: 850 })
      await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        )
      })
      const problems = await page.evaluate(() => {
        const overflow =
          document.documentElement.scrollWidth > window.innerWidth
            ? ["body"]
            : []
        const clips = [
          ...document.querySelectorAll<HTMLElement>(
            "button, [data-slot='card'], [data-slot='table-container'], .metric-value, .legend, .nav-wrap, .chart-caption"
          ),
        ]
          .filter((e) => e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 2)
          .map((e) => e.getAttribute("aria-label") || e.className.slice(0, 50))
        return [...overflow, ...clips]
      })
      expect(problems, query + " at " + width).toEqual([])
    }
  }
})

test("accessible names, semantics and text contrast on the main views", async ({
  page,
}) => {
  test.setTimeout(60_000)
  for (const query of [
    "",
    "?view=usage",
    "?view=commands",
    "?view=tools",
    "?entry=commands.git",
  ]) {
    await home(page, query)
    const scan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze()
    expect(
      scan.violations.map((v) => [
        v.id,
        v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary]),
      ]),
      query
    ).toEqual([])
  }
})
