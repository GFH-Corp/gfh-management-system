import type { FormEvent, ReactNode } from 'react'
import '../../../components/workflow/OrderWorkflowDialogs.css'

export function AdminConfirmDialog({
  open,
  title,
  subtitle,
  details,
  warningText,
  confirmLabel,
  danger = false,
  confirmDisabled = false,
  submitting,
  uncertainRetryAvailable = false,
  errorMessage,
  children,
  onConfirm,
  onRetrySameRequest,
  onRefresh,
  onClose,
}: {
  open: boolean
  title: string
  subtitle?: string
  details?: Array<{ label: string; value: string; highlight?: boolean }>
  warningText?: string
  confirmLabel: string
  danger?: boolean
  confirmDisabled?: boolean
  submitting: boolean
  uncertainRetryAvailable?: boolean
  errorMessage?: string
  children?: ReactNode
  onConfirm: () => void
  onRetrySameRequest?: () => void
  onRefresh?: () => void
  onClose: () => void
}) {
  if (!open) return null

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    if (uncertainRetryAvailable && onRetrySameRequest) {
      onRetrySameRequest()
      return
    }
    onConfirm()
  }

  return (
    <div
      className="wf-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adm64-confirm-title"
    >
      <div className="wf-dialog">
        <div className="wf-dialog-header">
          <div>
            <h2 id="adm64-confirm-title">{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>

        {details && details.length > 0 && (
          <div className="wf-summary-box">
            {details.map((row) => (
              <div
                key={row.label}
                className={`wf-summary-row ${row.highlight ? 'wf-summary-total' : ''}`}
              >
                <span>{row.label}</span>
                <strong>{row.value}</strong>
              </div>
            ))}
          </div>
        )}

        {warningText && <div className="wf-warning-box">{warningText}</div>}

        <form
          onSubmit={handleSubmit}
          noValidate
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          {children}

          {errorMessage && (
            <div className="wf-error" role="alert">
              {errorMessage}
            </div>
          )}

          <div className="wf-actions">
            {onRefresh && (
              <button
                type="button"
                className="wf-btn wf-btn-secondary"
                disabled={submitting}
                onClick={onRefresh}
              >
                Refresh Status
              </button>
            )}
            <button
              type="button"
              className="wf-btn wf-btn-secondary"
              disabled={submitting}
              onClick={onClose}
            >
              Cancel
            </button>
            {uncertainRetryAvailable && onRetrySameRequest ? (
              <button
                type="submit"
                className="wf-btn wf-btn-primary"
                disabled={submitting}
              >
                {submitting ? 'Retrying...' : 'Retry Exact Request'}
              </button>
            ) : (
              <button
                type="submit"
                className={`wf-btn ${danger ? 'wf-btn-danger' : 'wf-btn-primary'}`}
                disabled={submitting || confirmDisabled}
              >
                {submitting ? 'Saving...' : confirmLabel}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
