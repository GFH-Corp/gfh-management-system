export const MANILA_TIMEZONE = 'Asia/Manila'
export const MAX_ANALYTICS_RANGE_DAYS = 3660

export type ReportingPreset =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'last_30_days'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'last_year'
  | 'custom'

export type ParsedIsoDate = {
  year: number
  month: number
  day: number
}

export type ResolvedReportingPeriod = {
  start: string
  end: string
  label: string
  isPartialCurrent: boolean
}

export type ResolvedComparisonPeriod = {
  start: string
  end: string
  label: string
  isEquivalentElapsed: boolean
}

export type MetricComparison = {
  current: number | null
  previous: number | null
  absoluteDelta: number | null
  percentChange: number | null
  direction: 'up' | 'down' | 'flat' | 'new' | 'unavailable'
  summaryText: string
}

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/
const MS_PER_DAY = 86_400_000

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** Formats numeric calendar components to YYYY-MM-DD. */
export function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`
}

/** Parses and validates a strict YYYY-MM-DD calendar date. */
export function parseIsoDate(iso: string): ParsedIsoDate | null {
  const trimmed = iso.trim()
  const match = ISO_DATE_REGEX.exec(trimmed)
  if (!match) return null

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null

  const utc = new Date(Date.UTC(year, month - 1, day))
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null
  }

  return { year, month, day }
}

/** Returns today's calendar date in Asia/Manila as YYYY-MM-DD. */
export function getManilaToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: MANILA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)

  const year = Number(parts.find((p) => p.type === 'year')?.value)
  const month = Number(parts.find((p) => p.type === 'month')?.value)
  const day = Number(parts.find((p) => p.type === 'day')?.value)
  return formatIsoDate(year, month, day)
}

function toUtcDayNumber(iso: string): number {
  const parsed = parseIsoDate(iso)
  if (!parsed) {
    throw new Error(`Invalid ISO date: ${iso}`)
  }
  return Math.floor(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day) / MS_PER_DAY
  )
}

/** Adds deltaDays calendar days to an ISO YYYY-MM-DD date. */
export function addCalendarDays(iso: string, deltaDays: number): string {
  const parsed = parseIsoDate(iso)
  if (!parsed) {
    throw new Error(`Invalid ISO date: ${iso}`)
  }
  const utc = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + deltaDays))
  return formatIsoDate(
    utc.getUTCFullYear(),
    utc.getUTCMonth() + 1,
    utc.getUTCDate()
  )
}

/** Counts inclusive calendar days between start and end (both inclusive). */
export function diffCalendarDaysInclusive(start: string, end: string): number {
  return toUtcDayNumber(end) - toUtcDayNumber(start) + 1
}

/** Returns ISO weekday where 1 = Monday .. 7 = Sunday. */
export function getIsoWeekday(iso: string): number {
  const parsed = parseIsoDate(iso)
  if (!parsed) {
    throw new Error(`Invalid ISO date: ${iso}`)
  }
  const day = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay()
  return day === 0 ? 7 : day
}

/** Returns the Monday starting the Manila calendar week containing iso. */
export function startOfManilaWeek(iso: string): string {
  const weekday = getIsoWeekday(iso)
  return addCalendarDays(iso, -(weekday - 1))
}

/** Returns the 1st of the month containing iso. */
export function startOfManilaMonth(iso: string): string {
  const parsed = parseIsoDate(iso)
  if (!parsed) {
    throw new Error(`Invalid ISO date: ${iso}`)
  }
  return formatIsoDate(parsed.year, parsed.month, 1)
}

/** Returns the last calendar day (YYYY-MM-DD) of the given year and 1-based month. */
export function endOfManilaMonth(year: number, month: number): string {
  const utc = new Date(Date.UTC(year, month, 0))
  return formatIsoDate(
    utc.getUTCFullYear(),
    utc.getUTCMonth() + 1,
    utc.getUTCDate()
  )
}

/** Returns YYYY-01-01 for the year containing iso. */
export function startOfManilaYear(iso: string): string {
  const parsed = parseIsoDate(iso)
  if (!parsed) {
    throw new Error(`Invalid ISO date: ${iso}`)
  }
  return formatIsoDate(parsed.year, 1, 1)
}

function shiftYearMonth(
  year: number,
  month: number,
  deltaMonths: number
): { year: number; month: number } {
  const zeroBased = year * 12 + (month - 1) + deltaMonths
  const nextYear = Math.floor(zeroBased / 12)
  const nextMonth = (zeroBased % 12) + 1
  return { year: nextYear, month: nextMonth }
}

/** Validates an analytics date range against Manila calendar constraints (<= 3660 days, no future end). */
export function validateAnalyticsDateRange(
  start: string,
  end: string,
  todayManila: string = getManilaToday()
): { ok: true; days: number } | { ok: false; message: string } {
  if (!parseIsoDate(start) || !parseIsoDate(end)) {
    return {
      ok: false,
      message: 'Please enter valid start and end calendar dates.',
    }
  }
  if (!parseIsoDate(todayManila)) {
    return { ok: false, message: 'Unable to validate current business date.' }
  }
  if (start > end) {
    return {
      ok: false,
      message: 'Start date must be on or before the end date.',
    }
  }
  if (end > todayManila) {
    return {
      ok: false,
      message: 'Future end dates are not supported for historical analytics.',
    }
  }
  const days = diffCalendarDaysInclusive(start, end)
  if (days > MAX_ANALYTICS_RANGE_DAYS) {
    return {
      ok: false,
      message: `Reporting ranges cannot exceed ${MAX_ANALYTICS_RANGE_DAYS} calendar days.`,
    }
  }
  return { ok: true, days }
}

/** Resolves inclusive Manila calendar start/end dates for each reporting preset. */
export function resolveReportingPeriod(
  preset: ReportingPreset,
  todayManila: string = getManilaToday(),
  custom?: { start: string; end: string }
): ResolvedReportingPeriod {
  const parsedToday = parseIsoDate(todayManila)
  if (!parsedToday) {
    throw new Error(`Invalid Manila date: ${todayManila}`)
  }

  switch (preset) {
    case 'today':
      return {
        start: todayManila,
        end: todayManila,
        label: 'Today',
        isPartialCurrent: true,
      }
    case 'yesterday': {
      const y = addCalendarDays(todayManila, -1)
      return { start: y, end: y, label: 'Yesterday', isPartialCurrent: false }
    }
    case 'this_week':
      return {
        start: startOfManilaWeek(todayManila),
        end: todayManila,
        label: 'This Week',
        isPartialCurrent: true,
      }
    case 'last_7_days':
    case 'last_30_days': {
      const days = preset === 'last_7_days' ? 7 : 30
      return {
        start: addCalendarDays(todayManila, 1 - days),
        end: todayManila,
        label: `Last ${days} Days`,
        isPartialCurrent: true,
      }
    }
    case 'last_week': {
      const thisMon = startOfManilaWeek(todayManila)
      return {
        start: addCalendarDays(thisMon, -7),
        end: addCalendarDays(thisMon, -1),
        label: 'Last Week',
        isPartialCurrent: false,
      }
    }
    case 'this_month':
      return {
        start: startOfManilaMonth(todayManila),
        end: todayManila,
        label: 'This Month',
        isPartialCurrent: true,
      }
    case 'last_month': {
      const prev = shiftYearMonth(parsedToday.year, parsedToday.month, -1)
      return {
        start: formatIsoDate(prev.year, prev.month, 1),
        end: endOfManilaMonth(prev.year, prev.month),
        label: 'Last Month',
        isPartialCurrent: false,
      }
    }
    case 'this_year':
      return {
        start: startOfManilaYear(todayManila),
        end: todayManila,
        label: 'This Year',
        isPartialCurrent: true,
      }
    case 'last_year': {
      const prevYear = parsedToday.year - 1
      return {
        start: formatIsoDate(prevYear, 1, 1),
        end: formatIsoDate(prevYear, 12, 31),
        label: 'Last Year',
        isPartialCurrent: false,
      }
    }
    case 'custom': {
      const start = custom?.start?.trim() || startOfManilaMonth(todayManila)
      const end = custom?.end?.trim() || todayManila
      return {
        start,
        end,
        label: 'Custom Range',
        isPartialCurrent: end === todayManila,
      }
    }
  }
}

/**
 * Resolves the equivalent prior comparison period in Manila calendar dates.
 * Partial current periods compare equivalent elapsed calendar spans rather than
 * comparing a partial month/week against a full completed period.
 */
export function resolveComparisonPeriod(
  preset: ReportingPreset,
  currentStart: string,
  currentEnd: string
): ResolvedComparisonPeriod {
  const parsedStart = parseIsoDate(currentStart)
  const parsedEnd = parseIsoDate(currentEnd)
  if (!parsedStart || !parsedEnd) {
    throw new Error('Invalid reporting dates for comparison period.')
  }

  switch (preset) {
    case 'today': {
      const prev = addCalendarDays(currentStart, -1)
      return {
        start: prev,
        end: prev,
        label: 'Yesterday',
        isEquivalentElapsed: true,
      }
    }
    case 'yesterday': {
      const prev = addCalendarDays(currentStart, -1)
      return {
        start: prev,
        end: prev,
        label: 'Prior day',
        isEquivalentElapsed: false,
      }
    }
    case 'this_week':
      return {
        start: addCalendarDays(currentStart, -7),
        end: addCalendarDays(currentEnd, -7),
        label: 'Same elapsed days last week',
        isEquivalentElapsed: true,
      }
    case 'last_week':
      return {
        start: addCalendarDays(currentStart, -7),
        end: addCalendarDays(currentEnd, -7),
        label: 'Prior full week',
        isEquivalentElapsed: false,
      }
    case 'this_month': {
      const prev = shiftYearMonth(parsedStart.year, parsedStart.month, -1)
      const prevLastDay = Number(
        endOfManilaMonth(prev.year, prev.month).slice(-2)
      )
      const clampedDay = Math.min(parsedEnd.day, prevLastDay)
      return {
        start: formatIsoDate(prev.year, prev.month, 1),
        end: formatIsoDate(prev.year, prev.month, clampedDay),
        label: 'Equivalent days last month',
        isEquivalentElapsed: true,
      }
    }
    case 'last_month': {
      const twoMonthsAgo = shiftYearMonth(parsedStart.year, parsedStart.month, -1)
      return {
        start: formatIsoDate(twoMonthsAgo.year, twoMonthsAgo.month, 1),
        end: endOfManilaMonth(twoMonthsAgo.year, twoMonthsAgo.month),
        label: 'Prior full month',
        isEquivalentElapsed: false,
      }
    }
    case 'this_year': {
      const prevYear = parsedStart.year - 1
      const prevMonthLastDay = Number(
        endOfManilaMonth(prevYear, parsedEnd.month).slice(-2)
      )
      const clampedDay = Math.min(parsedEnd.day, prevMonthLastDay)
      return {
        start: formatIsoDate(prevYear, 1, 1),
        end: formatIsoDate(prevYear, parsedEnd.month, clampedDay),
        label: 'Equivalent elapsed period last year',
        isEquivalentElapsed: true,
      }
    }
    case 'last_year': {
      const prevYear = parsedStart.year - 1
      return {
        start: formatIsoDate(prevYear, 1, 1),
        end: formatIsoDate(prevYear, 12, 31),
        label: 'Prior full year',
        isEquivalentElapsed: false,
      }
    }
    case 'last_7_days':
    case 'last_30_days':
    case 'custom': {
      const spanDays = diffCalendarDaysInclusive(currentStart, currentEnd)
      const prevEnd = addCalendarDays(currentStart, -1)
      const prevStart = addCalendarDays(prevEnd, -(spanDays - 1))
      return {
        start: prevStart,
        end: prevEnd,
        label: `Immediately preceding ${spanDays} day${spanDays === 1 ? '' : 's'}`,
        isEquivalentElapsed: false,
      }
    }
  }
}

/** Safely compares current and prior metrics without dividing by zero when previous === 0. */
export function computeMetricComparison(
  current: number | null,
  previous: number | null
): MetricComparison {
  if (current === null || previous === null) {
    return {
      current,
      previous,
      absoluteDelta: null,
      percentChange: null,
      direction: 'unavailable',
      summaryText: 'Comparison unavailable',
    }
  }

  const delta = current - previous

  if (previous === 0) {
    if (current === 0) {
      return {
        current,
        previous,
        absoluteDelta: 0,
        percentChange: null,
        direction: 'flat',
        summaryText: 'No activity in either period',
      }
    }
    return {
      current,
      previous,
      absoluteDelta: delta,
      percentChange: null,
      direction: delta > 0 ? 'new' : 'down',
      summaryText: 'No prior-period baseline (previous was 0)',
    }
  }

  const pct = (delta / previous) * 100
  const direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'
  const sign = pct > 0 ? '+' : ''
  return {
    current,
    previous,
    absoluteDelta: delta,
    percentChange: pct,
    direction,
    summaryText: `${sign}${pct.toFixed(1)}% vs prior period`,
  }
}

/** Formats a YYYY-MM-DD Manila calendar date cleanly (e.g. "Dec 7, 2026"). */
export function formatManilaDateLabel(isoDate: string): string {
  const parsed = parseIsoDate(isoDate)
  if (!parsed) return isoDate
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 4, 0, 0))
  return date.toLocaleDateString('en-PH', {
    timeZone: MANILA_TIMEZONE,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

/** Formats an ISO timestamp in Asia/Manila time. */
export function formatManilaDateTime(isoTimestamp: string): string {
  const ms = Date.parse(isoTimestamp)
  if (!Number.isFinite(ms)) return isoTimestamp
  return new Date(ms).toLocaleString('en-PH', {
    timeZone: MANILA_TIMEZONE,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
