export const start = Date.parse("2026-12-11T00:00:00-05:00")
export const cutoff = Date.parse("2026-12-14T07:45:00-05:00")
export const hourMs = 3600000
export const hourCount = Math.ceil((cutoff - start) / hourMs)
