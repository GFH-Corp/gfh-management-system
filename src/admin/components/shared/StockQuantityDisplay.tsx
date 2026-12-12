export function StockQuantityDisplay({
  onHand,
  reserved,
  availableUnexpired,
  expiredOnHand = 0,
  inTransit = 0,
}: {
  onHand: number
  reserved: number
  availableUnexpired: number
  expiredOnHand?: number
  inTransit?: number
}) {
  return (
    <div className="adm64-stock-stack">
      <span className="adm64-stock-main">
        {availableUnexpired.toLocaleString('en-US')} avail. unexpired pcs
      </span>
      <span className="adm64-stock-sub">
        <span>On-hand: {onHand.toLocaleString('en-US')}</span>
        <span>Reserved: {reserved.toLocaleString('en-US')}</span>
        {expiredOnHand > 0 && (
          <span style={{ color: 'var(--admin-danger)' }}>
            Expired: {expiredOnHand.toLocaleString('en-US')}
          </span>
        )}
        {inTransit > 0 && (
          <span style={{ color: 'var(--admin-info)' }}>
            In transit: {inTransit.toLocaleString('en-US')}
          </span>
        )}
      </span>
    </div>
  )
}
