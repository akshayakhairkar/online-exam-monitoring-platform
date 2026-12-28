export function downloadFile(content, filename, contentType) {
    const url = URL.createObjectURL(new Blob([content], { type: contentType }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function toCsv(rows) {
    const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
}
