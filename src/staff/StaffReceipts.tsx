import { PosReceiptsList } from '../pos/PosReceiptsList.tsx'
import { useStaffOutletContext } from './staffOutletContext.ts'

function StaffReceipts() {
  const { staff, onAuthErrorRecheck } = useStaffOutletContext()

  return (
    <PosReceiptsList
      actorId={staff.id}
      title="My Walk-In Receipts"
      subtitle="Walk-in wholesale cash sales processed by your cashier account."
      posRoute="/staff/pos"
      receiptBasePath="/staff/receipts"
      onAuthErrorRecheck={onAuthErrorRecheck}
    />
  )
}

export default StaffReceipts
