import { useParams } from 'react-router-dom'
import { PosReceiptDetail } from '../pos/PosReceiptDetail.tsx'
import { useStaffOutletContext } from './staffOutletContext.ts'

function StaffReceiptDetail() {
  const { saleId } = useParams<{ saleId: string }>()
  const { staff, onAuthErrorRecheck } = useStaffOutletContext()

  return (
    <PosReceiptDetail
      actorId={staff.id}
      saleId={saleId}
      listRoute="/staff/receipts"
      posRoute="/staff/pos"
      onAuthErrorRecheck={onAuthErrorRecheck}
    />
  )
}

export default StaffReceiptDetail
