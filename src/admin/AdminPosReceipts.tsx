import { PosReceiptsList } from '../pos/PosReceiptsList.tsx'
import { useAdminOutletContext } from './adminOutletContext.ts'

function AdminPosReceipts() {
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()

  return (
    <PosReceiptsList
      actorId={admin.id}
      title="POS Transactions"
      subtitle="Complete audit history of walk-in POS transactions across all staff cashiers and historical records."
      receiptBasePath="/admin/pos/receipts"
      onAuthErrorRecheck={onAuthErrorRecheck}
    />
  )
}

export default AdminPosReceipts
