export interface ExcelColumn<T> {
  key: string;
  header: string;
  width?: number;
  getValue: (row: T) => string | number | null | undefined;
}

export async function exportToXlsx<T>(
  filename: string,
  sheetName: string,
  columns: ExcelColumn<T>[],
  rows: T[]
): Promise<void> {
  const ExcelJS = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Joher Tools';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(sheetName.slice(0, 31) || 'Data');
  sheet.columns = columns.map((col) => ({
    key: col.key,
    header: col.header,
    width: col.width ?? Math.max(14, col.header.length + 4),
  }));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF1F5F9' },
    };
  });

  for (const row of rows) {
    const record: Record<string, string | number> = {};
    for (const col of columns) {
      const val = col.getValue(row);
      record[col.key] = val === null || val === undefined ? '' : val;
    }
    sheet.addRow(record);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function downloadExcelTemplate(
  filename: string,
  sheetName: string,
  headers: string[],
  sampleRows: (string | number)[][] = []
): Promise<void> {
  const ExcelJS = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName.slice(0, 31) || 'Template');
  sheet.addRow(headers);
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headers.forEach((h, idx) => {
    sheet.getColumn(idx + 1).width = Math.max(16, h.length + 4);
  });
  for (const r of sampleRows) {
    sheet.addRow(r);
  }
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function cellValueToPrimitive(val: unknown): string | number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' ? null : trimmed;
  }
  if (typeof val === 'number') return val;
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if ('result' in obj) return cellValueToPrimitive(obj.result);
    if ('text' in obj && typeof obj.text === 'string') return obj.text.trim() || null;
    if ('richText' in obj && Array.isArray(obj.richText)) {
      const joined = obj.richText
        .map((part) => (part && typeof part === 'object' && 'text' in part ? String(part.text) : ''))
        .join('')
        .trim();
      return joined || null;
    }
  }
  return String(val).trim() || null;
}

export async function parseExcelFile(file: File): Promise<Record<string, unknown>[]> {
  const ExcelJS = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  const buffer = await file.arrayBuffer();
  await workbook.xlsx.load(buffer);

  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const headers: string[] = [];
  const headerRow = sheet.getRow(1);
  headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    const raw = cellValueToPrimitive(cell.value);
    headers[colNumber] = raw !== null ? String(raw).trim().toLowerCase() : '';
  });

  const rows: Record<string, unknown>[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const obj: Record<string, unknown> = {};
    let hasAnyValue = false;
    for (let c = 1; c < headers.length; c += 1) {
      const key = headers[c];
      if (!key) continue;
      const val = cellValueToPrimitive(row.getCell(c).value);
      if (val !== null) hasAnyValue = true;
      obj[key] = val;
    }
    if (hasAnyValue) {
      rows.push(obj);
    }
  });

  return rows;
}
