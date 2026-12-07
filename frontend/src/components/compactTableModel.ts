export function compactTableModel(recordCount: number, requestedPage: number, pageSize = 10) {
  const paginated = recordCount > 10, totalPages = Math.max(1, Math.ceil(recordCount / pageSize)), page = Math.max(1, Math.min(totalPages, requestedPage))
  const start = paginated ? (page - 1) * pageSize : 0, visibleCount = paginated ? Math.min(pageSize, Math.max(0, recordCount - start)) : recordCount
  return { paginated, totalPages, page, start, visibleCount, scrollable: visibleCount >= 7 }
}
