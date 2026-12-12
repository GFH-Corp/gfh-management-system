import type { ReactNode } from 'react'

export type AdminDataColumn<T> = {
  key: string
  header: string
  align?: 'left' | 'right'
  hideInPrint?: boolean
  render: (row: T) => ReactNode
}

export function AdminDataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  emptyTitle,
  emptyMessage,
  totalCount = 0,
  limit = 25,
  offset = 0,
  onPageChange,
  skeletonRows = 5,
}: {
  columns: readonly AdminDataColumn<T>[]
  rows: readonly T[]
  rowKey: (row: T) => string
  loading: boolean
  error: string
  onRetry?: () => void
  emptyTitle: string
  emptyMessage: string
  totalCount?: number
  limit?: number
  offset?: number
  onPageChange?: (nextOffset: number) => void
  skeletonRows?: number
}) {
  if (error) {
    return (
      <div className="adm64-table-card">
        <div className="adm64-error-box" role="alert">
          <h3>Unable to load records</h3>
          <p>{error}</p>
          {onRetry && (
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={onRetry}
            >
              Retry
            </button>
          )}
        </div>
      </div>
    )
  }

  if (loading && rows.length === 0) {
    return (
      <div className="adm64-table-card">
        <div className="adm64-table-scroll">
          <table className="adm64-table">
            <thead>
              <tr>
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={col.hideInPrint ? 'adm67-no-print' : undefined}
                    style={col.align === 'right' ? { textAlign: 'right' } : undefined}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: skeletonRows }).map((_, idx) => (
                <tr key={`sk-${idx}`}>
                  {columns.map((col) => (
                    <td key={`${col.key}-${idx}`}>
                      <div className="adm64-skeleton" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  if (!loading && rows.length === 0) {
    return (
      <div className="adm64-table-card">
        <div className="adm64-empty">
          <h3>{emptyTitle}</h3>
          <p>{emptyMessage}</p>
        </div>
      </div>
    )
  }

  const startNum = totalCount === 0 ? 0 : offset + 1
  const endNum = Math.min(totalCount, offset + rows.length)
  const hasPrev = offset > 0
  const hasNext = offset + rows.length < totalCount

  return (
    <div className="adm64-table-card">
      <div className="adm64-table-scroll">
        <table className="adm64-table">
          <thead>
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={col.hideInPrint ? 'adm67-no-print' : undefined}
                  style={col.align === 'right' ? { textAlign: 'right' } : undefined}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={col.hideInPrint ? 'adm67-no-print' : undefined}
                    style={col.align === 'right' ? { textAlign: 'right' } : undefined}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {onPageChange && totalCount > 0 && (
        <div className="adm64-pagination">
          <span>
            Showing {startNum}–{endNum} of {totalCount.toLocaleString('en-US')}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={!hasPrev || loading}
              onClick={() => onPageChange(Math.max(0, offset - limit))}
            >
              Previous
            </button>
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              disabled={!hasNext || loading}
              onClick={() => onPageChange(offset + limit)}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
