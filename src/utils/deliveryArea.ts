export type DeliveryRate = {
  code: string
  city: string
  barangay: string
  fee: number
  enabled: boolean
  revision: number
}
export const provinceName = 'Negros Occidental'

function normalize(value: string) {
  return value.trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ')
}

function cityKey(value: string) {
  const key = normalize(value).replace(/^city of | city$/g, '')
  if (/^e ?b magalona$/.test(key)) return 'enrique b magalona'
  return key === 'don salvador benedicto' ? 'salvador benedicto' : key
}
function barangayKey(value: string) {
  return normalize(value).replace(/^(barangay|brgy|bgy) /, '')
}

// Saved addresses may predate the dropdowns. Never guess an ambiguous match.
export function matchArea(rows: DeliveryRate[], province: string, city: string, barangay: string) {
  const supported = !province || normalize(province) === normalize(provinceName)
  const options = supported ? rows.filter(r => r.enabled && cityKey(r.city) === cityKey(city)) : []
  const found = options.filter(r => barangayKey(r.barangay) === barangayKey(barangay))
  const rate = found.find(r => r.barangay === barangay) ?? (found.length === 1 ? found[0] : null)
  return { options, rate, city: options[0]?.city ?? '' }
}

export function requiresHandoff(code: string) {
  return ['1804523014', '1804524005', '1804524020'].includes(code)
}
