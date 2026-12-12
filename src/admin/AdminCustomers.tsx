import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AdminReportsServiceError,
  fetchAdminCustomerList,
} from '../services/adminReportsService.ts'
import {
  getAdminAuthErrorReason,
  isCurrentAdminRequest,
} from '../utils/adminAuth.ts'
import { formatPhpCurrency } from '../utils/adminModel.ts'
import { formatCustomerStatusBadge } from '../utils/adminReportsModel.ts'
import type {
  AdminCustomerListResponse,
  AdminCustomerRow,
  CustomerStatusFilter,
} from '../utils/adminReportsModel.ts'
import { formatManilaDateTime } from '../utils/businessDates.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import {
  AdminDataTable,
  type AdminDataColumn,
} from './components/shared/AdminDataTable.tsx'
import { AdminFilterBar } from './components/shared/AdminFilterBar.tsx'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'
import './styles/adminReports.css'

const PAGE_LIMIT = 25

function formatCustomerFullName(c: AdminCustomerRow): string {
  const name = `${c.first_name} ${c.last_name}`.trim()
  return name || c.email
}

function AdminCustomers() {
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()
  const [searchInput, setSearchInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [status, setStatus] = useState<CustomerStatusFilter>('all')
  const [offset, setOffset] = useState(0)

  const [data, setData] = useState<AdminCustomerListResponse | null>(null)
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

  const loadCustomers = useCallback(async () => {
    const requestAdminId = admin.id
    const reqSeq = ++reqSeqRef.current
    setLoading(true)
    setError('')
    try {
      const res = await fetchAdminCustomerList({
        search: appliedSearch || null,
        status,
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
        err instanceof Error
          ? err.message
          : 'Unable to load customer directory.'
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
  }, [admin.id, appliedSearch, offset, onAuthErrorRecheck, status])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadCustomers()
    })
    return () => {
      active = false
    }
  }, [loadCustomers])

  const columns: AdminDataColumn<AdminCustomerRow>[] = [
    {
      key: 'name',
      header: 'Registered Customer',
      render: (c) => (
        <div>
          <Link to={`/admin/customers/${c.id}`} className="adm67-link">
            {formatCustomerFullName(c)}
          </Link>
          <span className="adm67-subtext">{c.email}</span>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Contact',
      render: (c) => c.phone || '—',
    },
    {
      key: 'status',
      header: 'Account Status',
      render: (c) => {
        const badge = formatCustomerStatusBadge(c.status)
        return (
          <div>
            <AdminStatusPill label={badge.label} tone={badge.tone} />
            {!c.profile_complete && (
              <span className="adm67-subtext">Profile incomplete</span>
            )}
          </div>
        )
      },
    },
    {
      key: 'orders',
      header: 'Online Orders',
      render: (c) => (
        <div>
          <strong>{c.order_count.toLocaleString('en-PH')} total</strong>
          <span className="adm67-subtext">
            {c.completed_order_count} completed
            {c.cancelled_order_count > 0
              ? ` · ${c.cancelled_order_count} cancelled`
              : ''}
          </span>
        </div>
      ),
    },
    {
      key: 'spend',
      header: 'Lifetime Merchandise',
      render: (c) => (
        <div>
          <strong>{formatPhpCurrency(c.lifetime_merchandise)}</strong>
          <span className="adm67-subtext">
            {c.last_order_at
              ? `Last order: ${formatManilaDateTime(c.last_order_at)}`
              : 'No orders placed yet'}
          </span>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Profile',
      render: (c) => (
        <Link to={`/admin/customers/${c.id}`} className="adm67-link">
          View History
        </Link>
      ),
    },
  ]

  return (
    <div className="adm67-page">
      <section className="admin-welcome-banner">
        <div className="admin-welcome-copy">
          <h1>Registered Customers</h1>
          <p>
            Searchable directory of registered online wholesale customer
            accounts and completed order activity.
          </p>
        </div>
      </section>

      <div className="adm67-banner info">
        <strong>Directory Scope:</strong> This directory lists registered online
        customer accounts only. Walk-in POS buyers are tracked separately in{' '}
        <Link to="/admin/sales" className="adm67-link">
          Sales &amp; Transactions
        </Link>
        . Customer personal records are protected from bulk export and account
        impersonation.
      </div>

      {data && (
        <div className="adm67-kpi-grid">
          <div className="adm67-kpi-card">
            <span className="adm67-kpi-label">Matching Customers</span>
            <span className="adm67-kpi-value">
              {data.total_count.toLocaleString('en-PH')}
            </span>
            <span className="adm67-kpi-sub">
              Status filter: {status === 'all' ? 'All accounts' : status}
            </span>
          </div>
        </div>
      )}

      <AdminFilterBar
        onSubmit={() => {
          setAppliedSearch(searchInput.trim())
          setOffset(0)
        }}
        onReset={() => {
          setSearchInput('')
          setAppliedSearch('')
          setStatus('all')
          setOffset(0)
        }}
      >
        <label className="adm64-filter-field search">
          <span>Search customers</span>
          <input
            type="search"
            className="adm64-input"
            placeholder="Name, email address, or phone..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </label>

        <label className="adm64-filter-field">
          <span>Account Status</span>
          <select
            className="adm64-select"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as CustomerStatusFilter)
              setOffset(0)
            }}
          >
            <option value="all">All accounts</option>
            <option value="verified">Verified</option>
            <option value="unverified">Unverified</option>
            <option value="disabled">Disabled</option>
          </select>
        </label>
      </AdminFilterBar>

      <AdminDataTable
        columns={columns}
        rows={data?.customers ?? []}
        rowKey={(c) => c.id}
        loading={loading}
        error={error}
        onRetry={() => void loadCustomers()}
        emptyTitle="No customers found"
        emptyMessage="No registered customer accounts match the selected filter."
        totalCount={data?.total_count ?? 0}
        limit={PAGE_LIMIT}
        offset={offset}
        onPageChange={setOffset}
      />
    </div>
  )
}

export default AdminCustomers
