/**
 * Demo-local XLSX writer — twin of the package's createXlsx
 * (filament-ui-react/components/actions, added in the parity
 * batch). The demo still consumes filament-ui-react 0.1.3 from
 * npm, which has the ExportAction xlsx format option but no file
 * writer, so the writer lives here until the package version
 * carrying it is published; then delete this file and import
 * { createXlsxBlob } from 'filament-ui-react/components/actions'
 * in actions.tsx (same signature).
 *
 * Dependency-free OOXML (.xlsx): a stored (uncompressed) ZIP of
 * the five parts Excel/LibreOffice/Google Sheets require, inline
 * strings (never formulas, so "=SUM(...)" stays text), numeric
 * and boolean cells typed, Excel limits enforced with RangeError.
 */

export type ExportCellValue =
  | string
  | number
  | boolean
  | Date
  | null
  | undefined;

export interface ExportColumn {
  /** Record field to read. */
  key: string;
  /** Header label; defaults to the key. */
  label?: string;
}

export interface XlsxOptions {
  /** Worksheet name (sanitized to Excel's rules). Default "Sheet1". */
  sheetName?: string;
}

export const XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const MAX_ROWS = 1_048_576;
const MAX_COLUMNS = 16_384;
const MAX_CELL_CHARS = 32_767;

function escapeXml(text: string): string {
  // Drop characters XML 1.0 forbids (control chars other than
  // tab/newline/carriage-return) — Excel rejects the whole file
  // when one slips through.
  const clean = text.replace(
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,
    ''
  );
  return clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 0 -> A, 25 -> Z, 26 -> AA, … */
function columnLetters(index: number): string {
  let letters = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function sanitizeSheetName(name: string | undefined): string {
  const cleaned = (name ?? 'Sheet1')
    .replace(/[\\/?*[\]:]/g, ' ')
    .trim()
    .slice(0, 31);
  return cleaned || 'Sheet1';
}

function cellXml(ref: string, value: unknown): string {
  if (value === null || value === undefined) return `<c r="${ref}"/>`;
  if (typeof value === 'number') {
    // NaN/Infinity have no spreadsheet representation; emit text
    // rather than invalid XML numbers.
    if (Number.isFinite(value)) return `<c r="${ref}"><v>${value}</v></c>`;
  }
  if (typeof value === 'boolean') {
    return `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
  }
  const text =
    value instanceof Date
      ? value.toISOString()
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value);
  if (text.length > MAX_CELL_CHARS) {
    throw new RangeError(
      `xlsx export: cell ${ref} exceeds Excel's ${MAX_CELL_CHARS}-character limit`
    );
  }
  const preserve = /^\s|\s$/.test(text) ? ' xml:space="preserve"' : '';
  return `<c r="${ref}" t="inlineStr"><is><t${preserve}>${escapeXml(text)}</t></is></c>`;
}

function sheetXml<Row extends Record<string, unknown>>(
  columns: ExportColumn[],
  rows: Row[]
): string {
  const rowXml = (values: unknown[], rowIndex: number): string => {
    const cells = values
      .map((value, col) => cellXml(`${columnLetters(col)}${rowIndex + 1}`, value))
      .join('');
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  };
  const header = rowXml(
    columns.map((column) => column.label ?? column.key),
    0
  );
  const body = rows
    .map((row, i) =>
      rowXml(
        columns.map((column) => row[column.key]),
        i + 1
      )
    )
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetData>${header}${body}</sheetData></worksheet>`
  );
}

/* ------------------------------------------------------------------ */
/* Stored-ZIP writer (no compression, fixed 1980-01-01 timestamps     */
/* so identical input produces identical bytes).                      */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStored(entries: { name: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    const size = entry.data.length;

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); // local file header
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 filename flag
    local.setUint16(8, 0, true); // stored
    local.setUint16(10, 0, true); // time
    local.setUint16(12, 0x21, true); // date 1980-01-01
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), name, entry.data);

    const header = new DataView(new ArrayBuffer(46));
    header.setUint32(0, 0x02014b50, true); // central directory
    header.setUint16(4, 20, true); // version made by
    header.setUint16(6, 20, true); // version needed
    header.setUint16(8, 0x0800, true);
    header.setUint16(10, 0, true);
    header.setUint16(12, 0, true);
    header.setUint16(14, 0x21, true);
    header.setUint32(16, crc, true);
    header.setUint32(20, size, true);
    header.setUint32(24, size, true);
    header.setUint16(28, name.length, true);
    header.setUint32(42, offset, true);
    central.push(new Uint8Array(header.buffer), name);

    offset += 30 + name.length + size;
  }

  const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); // end of central directory
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + 22);
  let pos = 0;
  for (const chunk of [...chunks, ...central, new Uint8Array(end.buffer)]) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

/**
 * Build an .xlsx file (header row + one row per record) as bytes.
 * Columns may be plain field names or { key, label } pairs.
 */
export function createXlsx<Row extends Record<string, unknown>>(
  columns: (string | ExportColumn)[],
  rows: Row[],
  options: XlsxOptions = {}
): Uint8Array {
  if (columns.length === 0) {
    throw new RangeError('xlsx export: at least one column is required');
  }
  if (columns.length > MAX_COLUMNS) {
    throw new RangeError(
      `xlsx export: ${columns.length} columns exceeds Excel's ${MAX_COLUMNS} limit`
    );
  }
  if (rows.length + 1 > MAX_ROWS) {
    throw new RangeError(
      `xlsx export: ${rows.length} rows exceeds Excel's ${MAX_ROWS - 1} data-row limit`
    );
  }
  const cols: ExportColumn[] = columns.map((column) =>
    typeof column === 'string' ? { key: column } : column
  );
  const sheetName = escapeXml(sanitizeSheetName(options.sheetName));
  const encoder = new TextEncoder();
  const part = (name: string, xml: string) => ({
    name,
    data: encoder.encode(xml),
  });

  return zipStored([
    part(
      '[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '</Types>'
    ),
    part(
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>'
    ),
    part(
      'xl/workbook.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`
    ),
    part(
      'xl/_rels/workbook.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '</Relationships>'
    ),
    part('xl/worksheets/sheet1.xml', sheetXml(cols, rows)),
  ]);
}

/** createXlsx as a Blob with the spreadsheet MIME type, ready to download. */
export function createXlsxBlob<Row extends Record<string, unknown>>(
  columns: (string | ExportColumn)[],
  rows: Row[],
  options: XlsxOptions = {}
): Blob {
  // Copy into a plain ArrayBuffer-backed view for BlobPart typing.
  const bytes = createXlsx(columns, rows, options);
  return new Blob([bytes.buffer as ArrayBuffer], { type: XLSX_MIME_TYPE });
}
