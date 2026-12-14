// OpenAI Standard API prices in USD per million tokens. Use the default 30-minute cache lifetime.
export const pricingSource =
  "https://developers.openai.com/api/docs/models/gpt-6.3-astra"
export const longContextThreshold = 272_000
export const rates = {
  standard: { input: 8, cached: 0.4, written: 10, output: 40 },
  long: { input: 16, cached: 0.8, written: 20, output: 60 },
}

export type TokenCounts = Record<keyof typeof rates.standard, number>
export const tokenKinds = ["input", "cached", "written", "output"] as const
export const tokenLabels = {
  input: "Uncached input",
  cached: "Cached input",
  written: "Cache writes",
  output: "Output",
}
export function emptyCounts(): TokenCounts {
  return { input: 0, cached: 0, written: 0, output: 0 }
}

// Use integer billionths of a dollar until display so hourly and daily subtotals reconcile.
const nanoPerDollar = 1_000_000_000
export const dollars = (nanoUsd: number) => nanoUsd / nanoPerDollar
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
})
export const money = (value: number) => usd.format(value)

export function priceRows(
  counts: TokenCounts,
  long: TokenCounts = emptyCounts()
) {
  return tokenKinds.map((key) => {
    const tokens =
      key === "input"
        ? counts.input - counts.cached - counts.written
        : counts[key]
    const extended =
      key === "input" ? long.input - long.cached - long.written : long[key]
    const normal = tokens - extended
    const subtotal =
      normal * Math.round(rates.standard[key] * 1000) +
      extended * Math.round(rates.long[key] * 1000)
    return {
      key,
      label: tokenLabels[key],
      tokens,
      normal,
      extended,
      costNanoUsd: subtotal,
    }
  })
}
export function costNanoUsd(counts: TokenCounts, long?: TokenCounts) {
  return priceRows(counts, long).reduce(
    (total, row) => total + row.costNanoUsd,
    0
  )
}
