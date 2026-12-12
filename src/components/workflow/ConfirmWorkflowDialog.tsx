import './OrderWorkflowDialogs.css'

export type ConfirmDialogDetailRow = {
  label: string
  value: string
  highlight?: boolean
}

export function ConfirmWorkflowDialog({
  open,
  title,
  subtitle,
  details,
  warningText,
  confirmLabel,
  submitting,
  uncertainRetryAvailable,
  errorMessage,
  onConfirm,
  onRetrySameRequest,
  onRefreshStatus,
  onClose,
}: {
  open: boolean
  title: string
  subtitle: string
  details: ConfirmDialogDetailRow[]
  warningText?: string
  confirmLabel: string
  submitting: boolean
  uncertainRetryAvailable: boolean
  errorMessage: string
  onConfirm: () => void
  onRetrySameRequest: () => void
  onRefreshStatus: () => void
  onClose: () => void
}) {
  if (!open) return null

  return (
    <div
      className="wf-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wf-confirm-title"
    >
      <div className="wf-dialog">
        <div className="wf-dialog-header">
          <div>
            <h2 id="wf-confirm-title">{title}</h2>
            <p>{subtitle}</p>
          </div>
        </div>

        {details.length > 0 && (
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

        {warningText && <div className="wf-notice">{warningText}</div>}

        {errorMessage && (
          <div className="wf-error" role="alert">
            {errorMessage}
          </div>
        )}

        <div className="wf-dialog-actions">
          {uncertainRetryAvailable && (
            <button
              type="button"
              className="wf-btn"
              disabled={submitting}
              onClick={onRefreshStatus}
            >
              Refresh order status
            </button>
          )}
          <button
            type="button"
            className="wf-btn"
            disabled={submitting}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="wf-btn wf-btn-primary"
            disabled={submitting}
            aria-busy={submitting}
            onClick={uncertainRetryAvailable ? onRetrySameRequest : onConfirm}
          >
            {submitting
              ? 'Processing...'
              : uncertainRetryAvailable
                ? 'Retry same request'
                : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export default ConfirmWorkflowDialog
