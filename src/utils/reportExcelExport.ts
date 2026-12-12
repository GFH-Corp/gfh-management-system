import type { Cell, Row } from 'write-excel-file/browser'
import { sanitizeSpreadsheetCellText } from './adminReportsModel.ts'
import { formatManilaDateTime } from './businessDates.ts'

export type ExcelCellValue = string | number | boolean | null | undefined

export type ExcelReportColumn<T> = {
  header: string
  width?: number
  format?: string
  value: (row: T) => ExcelCellValue
}

export type ExcelReportSheet<T = Record<string, unknown>> = {
  name: string
  title: string
  metadata: Array<{ label: string; value: string }>
  columns: ExcelReportColumn<T>[]
  rows: T[]
  disclaimer?: string
}

export const MANAGEMENT_REPORT_DISCLAIMER =
  'Management report for internal business analysis only. Not an official tax invoice, BIR receipt, or audited financial statement.'

function normalizeSheetName(raw: string, fallbackIndex: number): string {
  const cleaned = raw
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return `Sheet ${fallbackIndex + 1}`
  return cleaned.slice(0, 31)
}

function toSafeCell(value: ExcelCellValue, format?: string): Cell {
  if (value === null || value === undefined || value === '') {
    return null
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    return {
      type: Number,
      value,
      ...(format ? { format } : {}),
    }
  }
  if (typeof value === 'boolean') {
    return {
      type: Boolean,
      value,
    }
  }
  return {
    type: String,
    value: sanitizeSpreadsheetCellText(String(value)),
  }
}

export function buildSheetRows<T>(sheet: ExcelReportSheet<T>): Row[] {
  const rows: Row[] = []

  rows.push([
    {
      type: String,
      value: sanitizeSpreadsheetCellText(sheet.title),
      fontWeight: 'bold',
      fontSize: 13,
    },
  ])

  const generatedAt = formatManilaDateTime(new Date().toISOString())
  const fullMeta = [
    ...sheet.metadata,
    { label: 'Generated (Asia/Manila)', value: generatedAt },
    {
      label: 'Notice',
      value: sheet.disclaimer ?? MANAGEMENT_REPORT_DISCLAIMER,
    },
  ]

  for (const item of fullMeta) {
    rows.push([
      {
        type: String,
        value: sanitizeSpreadsheetCellText(item.label),
        fontWeight: 'bold',
      },
      {
        type: String,
        value: sanitizeSpreadsheetCellText(item.value),
      },
    ])
  }

  rows.push([])

  rows.push(
    sheet.columns.map((col) => ({
      type: String,
      value: sanitizeSpreadsheetCellText(col.header),
      fontWeight: 'bold',
      backgroundColor: '#E8EEF7',
    }))
  )

  for (const item of sheet.rows) {
    rows.push(sheet.columns.map((col) => toSafeCell(col.value(item), col.format)))
  }

  return rows
}

export async function exportReportWorkbookToXlsx(params: {
  fileName: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sheets: ExcelReportSheet<any>[]
}): Promise<void> {
  const safeName = params.fileName.endsWith('.xlsx')
    ? params.fileName
    : `${params.fileName}.xlsx`

  const preparedSheets = params.sheets.map((sheet, index) => ({
    sheet: normalizeSheetName(sheet.name, index),
    data: buildSheetRows(sheet),
    columns: sheet.columns.map((col) => ({ width: col.width ?? 18 })),
  }))

  const { default: writeXlsxFile } = await import('write-excel-file/browser')

  if (preparedSheets.length === 1) {
    const single = preparedSheets[0]
    await writeXlsxFile(single.data, {
      sheet: single.sheet,
      columns: single.columns,
    }).toFile(safeName)
    return
  }

  await writeXlsxFile(preparedSheets).toFile(safeName)
}
