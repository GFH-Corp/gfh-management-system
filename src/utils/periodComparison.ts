import { formatPhpCurrency } from './adminModel.ts'
import { computeMetricComparison } from './businessDates.ts'
import type { MetricComparison } from './businessDates.ts'

export type ComparisonMetricFormat = 'currency' | 'integer'

export type ComparisonMetricInput = {
  key: string
  label: string
  current: number | null
  previous: number | null
  format: ComparisonMetricFormat
  unavailableLabel?: string
}

export type ComparisonMetricRow = {
  key: string
  label: string
  selectedDisplay: string
  previousDisplay: string
  deltaDisplay: string
  noteDisplay: string
  comparison: MetricComparison
}

function formatMetricValue(
  value: number | null,
  format: ComparisonMetricFormat,
  unavailableLabel: string
): string {
  if (value === null || !Number.isFinite(value)) {
    return unavailableLabel
  }
  return format === 'currency'
    ? formatPhpCurrency(value)
    : value.toLocaleString('en-PH')
}

function formatMetricDelta(
  delta: number | null,
  format: ComparisonMetricFormat
): string {
  if (delta === null || !Number.isFinite(delta)) {
    return '—'
  }
  if (delta === 0) {
    return format === 'currency' ? formatPhpCurrency(0) : '0'
  }
  const absFormatted =
    format === 'currency'
      ? formatPhpCurrency(Math.abs(delta))
      : Math.abs(delta).toLocaleString('en-PH')
  return delta > 0 ? `+${absFormatted}` : `-${absFormatted}`
}

/**
 * Builds a display-ready comparison row from current and previous metric values.
 * Handles zero baselines without Infinity/NaN and preserves unavailable gross profit
 * whenever either period has incomplete cost records (null).
 */
export function buildComparisonMetricRow(
  input: ComparisonMetricInput
): ComparisonMetricRow {
  const unavailableLabel = input.unavailableLabel ?? 'Unavailable'
  const safeCurrent =
    input.current !== null && Number.isFinite(input.current)
      ? input.current
      : null
  const safePrevious =
    input.previous !== null && Number.isFinite(input.previous)
      ? input.previous
      : null

  const comparison = computeMetricComparison(safeCurrent, safePrevious)

  return {
    key: input.key,
    label: input.label,
    selectedDisplay: formatMetricValue(
      safeCurrent,
      input.format,
      unavailableLabel
    ),
    previousDisplay: formatMetricValue(
      safePrevious,
      input.format,
      unavailableLabel
    ),
    deltaDisplay: formatMetricDelta(comparison.absoluteDelta, input.format),
    noteDisplay: comparison.summaryText,
    comparison,
  }
}

export function buildComparisonRows(
  inputs: ComparisonMetricInput[]
): ComparisonMetricRow[] {
  return inputs.map(buildComparisonMetricRow)
}
