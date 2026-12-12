import { useParams } from 'react-router-dom'
import { PosReceiptDetail } from '../pos/PosReceiptDetail.tsx'
import { useAdminOutletContext } from './adminOutletContext.ts'

function AdminPosReceiptDetail() {
  const { saleId } = useParams<{ saleId: string }>()
  const { admin, onAuthErrorRecheck } = useAdminOutletContext()

  return (
    <PosReceiptDetail
      actorId={admin.id}
      saleId={saleId}
      listRoute="/admin/pos/receipts"
      onAuthErrorRecheck={onAuthErrorRecheck}
    />
  )
}

export default AdminPosReceiptDetail
