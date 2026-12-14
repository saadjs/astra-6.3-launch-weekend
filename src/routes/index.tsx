import { createFileRoute } from "@tanstack/react-router"
import { Dashboard } from "@/components/report/dashboard"
import { validateFilters } from "@/data/report"

export const Route = createFileRoute("/")({
  validateSearch: validateFilters,
  component: Report,
})

function Report() {
  const filters = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <Dashboard
      filters={filters}
      onChange={(next) => {
        void navigate({
          search: validateFilters({ ...filters, ...next }),
          resetScroll: next.view !== undefined && next.view !== filters.view,
          replace: next.view === undefined && next.day === undefined,
        })
      }}
    />
  )
}
