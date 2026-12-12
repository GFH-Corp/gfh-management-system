import { PosWorkspace } from '../pos/PosWorkspace.tsx'
import { useStaffOutletContext } from './staffOutletContext.ts'

function StaffPos() {
  const { staff, onAuthErrorRecheck } = useStaffOutletContext()

  return (
    <PosWorkspace
      actorId={staff.id}
      actorName={staff.displayName}
      receiptsRoute="/staff/receipts"
      onAuthErrorRecheck={onAuthErrorRecheck}
    />
  )
}

export default StaffPos
