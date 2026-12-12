import type { FormEvent, ReactNode } from 'react'

export function AdminFilterBar({
  onSubmit,
  onReset,
  showReset = true,
  children,
}: {
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void
  onReset?: () => void
  showReset?: boolean
  children: ReactNode
}) {
  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSubmit?.(event)
  }

  return (
    <form className="adm64-filter-bar" onSubmit={handleFormSubmit}>
      {children}
      {(onSubmit || (showReset && onReset)) && (
        <div className="adm64-filter-actions">
          {onSubmit && (
            <button type="submit" className="admin-btn admin-btn-primary">
              Apply
            </button>
          )}
          {showReset && onReset && (
            <button
              type="button"
              className="admin-btn admin-btn-secondary"
              onClick={onReset}
            >
              Reset
            </button>
          )}
        </div>
      )}
    </form>
  )
}
