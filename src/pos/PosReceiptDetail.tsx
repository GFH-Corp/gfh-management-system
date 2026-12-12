import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { PosStaffServiceError, fetchPosSaleDetail } from '../services/posStaffService.ts'
import type { AdminAuthErrorReason } from '../utils/adminAuth.ts'
import { getAdminAuthErrorReason } from '../utils/adminAuth.ts'
import type { PosReceipt } from '../utils/posStaffModel.ts'
import { PosReceiptCard } from './PosReceiptCard.tsx'

export function PosReceiptDetail({
  actorId,
  saleId,
  listRoute,
  posRoute,
  onAuthErrorRecheck,
}: {
  actorId: string
  saleId: string | undefined
  listRoute: string
  posRoute?: string
  onAuthErrorRecheck: (reason?: AdminAuthErrorReason) => Promise<void>
}) {
  const [receipt, setReceipt] = useState<PosReceipt | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const activeActorRef = useRef<string | null>(actorId)
  const seqRef = useRef(0)

  useEffect(() => {
    activeActorRef.current = actorId
    return () => {
      activeActorRef.current = null
    }
  }, [actorId])

  const loadDetail = useCallback(async () => {
    if (!saleId) {
      setLoading(false)
      setError('Missing walk-in sale identifier.')
      return
    }
    const reqActor = actorId
    const reqSeq = ++seqRef.current
    setLoading(true)
    setError('')

    try {
      const data = await fetchPosSaleDetail(saleId)
      if (activeActorRef.current !== reqActor || seqRef.current !== reqSeq) {
        return
      }
      setReceipt(data)
      setLoading(false)
    } catch (err) {
      if (activeActorRef.current !== reqActor || seqRef.current !== reqSeq) {
        return
      }
      setLoading(false)
      if (
        err instanceof PosStaffServiceError &&
        err.classified.requiresAuthRecheck
      ) {
        void onAuthErrorRecheck(getAdminAuthErrorReason(err.classified.code))
      }
      setError(
        err instanceof Error ? err.message : 'Unable to load POS receipt.'
      )
    }
  }, [actorId, onAuthErrorRecheck, saleId])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => {
      if (active) void loadDetail()
    })
    return () => {
      active = false
    }
  }, [loadDetail])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="admin-page-header pos66-no-print">
        <div>
          <h1 className="admin-page-title">
            {receipt ? `Receipt: ${receipt.sale.sale_number}` : 'Walk-In Receipt'}
          </h1>
          <p className="admin-page-subtitle">
            Historical walk-in sale snapshot preserved with item prices, tender,
            and cashier name at time of sale.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Link to={listRoute} className="admin-btn admin-btn-secondary">
            {posRoute ? 'Back to Receipts' : 'Back to POS Transactions'}
          </Link>
          {posRoute && (
            <Link to={posRoute} className="admin-btn admin-btn-secondary">
              New POS Sale
            </Link>
          )}
          {receipt && (
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => window.print()}
            >
              Reprint Receipt
            </button>
          )}
        </div>
      </div>

      {loading && (
        <div className="admin-card" style={{ padding: 24 }}>
          Loading walk-in receipt...
        </div>
      )}

      {!loading && error && (
        <div className="admin-card" style={{ padding: 24 }}>
          <div className="admin-alert admin-alert-danger" role="alert">
            {error}
          </div>
          <div style={{ marginTop: 12, display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => void loadDetail()}
            >
              Retry
            </button>
            <Link to={listRoute} className="admin-btn admin-btn-secondary">
              Back to Receipts
            </Link>
          </div>
        </div>
      )}

      {!loading && !error && receipt && <PosReceiptCard receipt={receipt} />}
    </div>
  )
}
