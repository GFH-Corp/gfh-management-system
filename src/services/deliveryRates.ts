import { getSupabaseClient } from '../lib/supabaseClient.ts'
import type { DeliveryRate } from '../utils/deliveryArea.ts'

export async function fetchRates(admin = false): Promise<DeliveryRate[]> {
  const { data, error } = await getSupabaseClient().rpc('list_delivery_rates', { p_admin: admin })
  if (error || !Array.isArray(data) || !data.every(row =>
    row && typeof row.city === 'string' && typeof row.barangay === 'string' &&
    typeof row.code === 'string' && typeof row.enabled === 'boolean' &&
    Number.isFinite(row.fee) && row.fee >= 0 && Number.isInteger(row.revision)
  )) throw new Error('Could not load delivery rates. Please try again.')
  return data
}

export async function saveRate(row: DeliveryRate) {
  const { error } = await getSupabaseClient().rpc('save_delivery_rate', {
    p_code: row.code, p_fee: row.fee, p_enabled: row.enabled,
    p_revision: row.revision, p_barangay: row.revision ? null : row.barangay,
  })
  if (error) throw new Error(
    error.message.includes('GFH_RATE_CHANGED') ? 'Another admin changed this rate. Reload before editing.' :
    error.code === '23505' ? 'That barangay or PSGC code already exists.' :
    'Could not confirm the update. Reload to check the rate before retrying.'
  )
}
