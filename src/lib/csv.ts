/**
 * Quotes a CSV cell and neutralises spreadsheet formula injection: values starting with
 * = + - @ tab or CR get a leading single quote so they are read as text.
 */
export function toCsvCell(value: unknown): string {
    let text = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
}

export function toCsvRow(values: unknown[]): string {
    return values.map(toCsvCell).join(',');
}
