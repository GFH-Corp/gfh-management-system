import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AdminReportsServiceError,
  fetchAdminActivityList,
} from '../services/adminReportsService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import type {
  AdminActivityListResponse,
  AdminActivityLogRow,
} from '../utils/adminReportsModel.ts'
import {
  formatManilaDateTime,
  getManilaToday,
  resolveReportingPeriod,
  startOfManilaMonth,
  validateAnalyticsDateRange,
} from '../utils/businessDates.ts'
import type { ReportingPreset } from '../utils/businessDates.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import DateRangeFilter from './components/DateRangeFilter.tsx'
import {
  AdminDataTable,
  type AdminDataColumn,
} from './components/shared/AdminDataTable.tsx'
import { AdminFilterBar } from './components/shared/AdminFilterBar.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'
import './styles/adminReports.css'

const PAGE_LIMIT = 25

function formatSummaryValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return value.toLocaleString('en-PH')
  if (typeof value === 'string') return value
  return String(value)
}

function AdminActivityLogs() {
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()
  const [initialToday] = useState(() => getManilaToday())
  const [preset, setPreset] = useState<ReportingPreset>('this_month')
  const [customStart, setCustomStart] = useState(() =>
    startOfManilaMonth(initialToday)
  )
  const [customEnd, setCustomEnd] = useState(() => initialToday)

  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [entityType, setEntityType] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [offset, setOffset] = useState(0)

  const [data, setData] = useState<AdminActivityListResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const activeAdminRef = useRef<string | null>(admin.id)
  const reqSeqRef = useRef(0)

  useEffect(() => {
    activeAdminRef.current = admin.id
    return () => {
      activeAdminRef.current = null
    }
  }, [admin.id])

  const activePeriod = resolveReportingPeriod(preset, initialToday, {
    start: customStart,
    end: customEnd,
  })
  const rangeValidation = validateAnalyticsDateRange(
    activePeriod.start,
    activePeriod.end,
    initialToday
  )

  const handleSelectPreset = (next: ReportingPreset) => {
    if (next === 'custom' && preset !== 'custom') {
      setCustomStart(activePeriod.start)
      setCustomEnd(activePeriod.end)
    }
    setPreset(next)
    setOffset(0)
  }

  const loadLogs = useCallback(async () => {
    if (!rangeValidation.ok) {
      setData(null)
      setLoading(false)
      setError('')
      return
    }
    const requestAdminId = admin.id
    const reqSeq = ++reqSeqRef.current
    setLoading(true)
    setError('')
    try {
      const res = await fetchAdminActivityList({
        start: activePeriod.start,
        end: activePeriod.end,
        search: appliedSearch || null,
        entityType: entityType || null,
        action: actionFilter || null,
        limit: PAGE_LIMIT,
        offset,
      })
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          reqSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      setData(res)
    } catch (err) {
      if (
        !isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          reqSeqRef.current,
          reqSeq
        )
      ) {
        return
      }
      if (
        err instanceof AdminReportsServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setData(null)
      setError(
        err instanceof Error ? err.message : 'Unable to load activity logs.'
      )
    } finally {
      if (
        isCurrentAdminRequest(
          activeAdminRef.current,
          requestAdminId,
          reqSeqRef.current,
          reqSeq
        )
      ) {
        setLoading(false)
      }
    }
  }, [
    actionFilter,
    activePeriod.end,
    activePeriod.start,
    admin.id,
    appliedSearch,
    entityType,
    offset,
    onAuthErrorRecheck,
    rangeValidation.ok,
  ])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadLogs()
    })
    return () => {
      active = false
    }
  }, [loadLogs])

  const columns: AdminDataColumn<AdminActivityLogRow>[] = [
    {
      key: 'timestamp',
      header: 'Timestamp (Manila)',
      render: (log) => (
        <span className="adm67-mono">
          {formatManilaDateTime(log.created_at)}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (log) => (
        <div>
          <strong>{log.actor_name ?? 'System'}</strong>
          <span className="adm67-subtext">{log.description}</span>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action & Entity',
      render: (log) => (
        <div>
          <AdminStatusPill label={log.action} tone="info" />
          <span className="adm67-subtext">
            {log.entity_type}
            {log.entity_id ? ` · ${log.entity_id.slice(0, 8)}` : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'summary',
      header: 'Summary Details',
      render: (log) => {
        const entries = log.summary ? Object.entries(log.summary).slice(0, 6) : []
        if (entries.length === 0) {
          return <span className="adm67-subtext">No additional details</span>
        }
        return (
          <div className="adm67-summary-tags">
            {entries.map(([k, v]) => (
              <span key={k} className="adm67-summary-tag">
                <strong>{k.replace(/_/g, ' ')}:</strong>{' '}
                {formatSummaryValue(v)}
              </span>
            ))}
          </div>
        )
      },
    },
  ]

  return (
    <div className="adm67-page">
      <section className="admin-welcome-banner">
        <div className="admin-welcome-copy">
          <h1>Activity Logs</h1>
          <p>
            Read-only operational audit trail of administrator and staff
            workflow events. Sensitive payloads and credentials are excluded.
          </p>
        </div>
      </section>

      <DateRangeFilter
        preset={preset}
        customStart={customStart}
        customEnd={customEnd}
        todayManila={initialToday}
        activeStart={activePeriod.start}
        activeEnd={activePeriod.end}
        showCompare={false}
        compareEnabled={false}
        comparisonLabel=""
        comparisonStart={activePeriod.start}
        comparisonEnd={activePeriod.end}
        channel={null}
        rangeError={rangeValidation.ok ? '' : rangeValidation.message}
        onSelectPreset={handleSelectPreset}
        onChangeCustomStart={(v) => {
          setCustomStart(v)
          setOffset(0)
        }}
        onChangeCustomEnd={(v) => {
          setCustomEnd(v)
          setOffset(0)
        }}
        onChangeChannel={() => undefined}
        onToggleCompare={() => undefined}
      />

      <AdminFilterBar
        onSubmit={() => {
          setAppliedSearch(searchInput.trim())
          setOffset(0)
        }}
        onReset={() => {
          setSearchInput('')
          setAppliedSearch('')
          setEntityType('')
          setActionFilter('')
          setOffset(0)
        }}
      >
        <label className="adm64-filter-field search">
          <span>Search logs</span>
          <input
            type="search"
            className="adm64-input"
            placeholder="Actor, action, entity type, or reference..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </label>

        <label className="adm64-filter-field">
          <span>Entity Type</span>
          <select
            className="adm64-select"
            value={entityType}
            onChange={(e) => {
              setEntityType(e.target.value)
              setOffset(0)
            }}
          >
            <option value="">All entities</option>
            {(data?.entity_types ?? []).map((et) => (
              <option key={et} value={et}>
                {et}
              </option>
            ))}
          </select>
        </label>

        <label className="adm64-filter-field">
          <span>Action</span>
          <select
            className="adm64-select"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value)
              setOffset(0)
            }}
          >
            <option value="">All actions</option>
            {(data?.actions ?? []).map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </label>
      </AdminFilterBar>

      <AdminDataTable
        columns={columns}
        rows={data?.logs ?? []}
        rowKey={(l) => l.id}
        loading={loading}
        error={error}
        onRetry={() => void loadLogs()}
        emptyTitle="No activity log entries found"
        emptyMessage="No recorded administrator or staff events match the selected date range and filters."
        totalCount={data?.total_count ?? 0}
        limit={PAGE_LIMIT}
        offset={offset}
        onPageChange={setOffset}
      />
    </div>
  )
}

export default AdminActivityLogs
