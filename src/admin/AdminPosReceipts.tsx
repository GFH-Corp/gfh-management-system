import { PosReceiptsList } from '../pos/PosReceiptsList.tsx'
import { useAdminOutletContext } from './adminOutletContext.ts'

function AdminPosReceipts() {
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()

  return (
    <PosReceiptsList
      actorId={admin.id}
      title="POS Transactions"
      receiptBasePath="/admin/pos/receipts"
      onAuthErrorRecheck={onAuthErrorRecheck}
    />
  )
}

export default AdminPosReceipts
