// Creates the sample files. Run with: npm run samples
import { createWriteStream, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import writeExcel from 'write-excel-file/node';

const out = (name) => fileURLToPath(new URL(name, import.meta.url));
const day = (n) => new Date(Date.UTC(2026, 10, 1 + n));
const dmy = (d) => d.toISOString().slice(0, 10).split('-').reverse().join('/');
const inr = (n) => n.toLocaleString('en-IN', { minimumFractionDigits: 2 });
const finish = (doc, name) => new Promise((done) => { doc.pipe(createWriteStream(out(name))).on('finish', done); doc.end(); });

// 1. Excel report with a title above the column names and a total below
const excel = [
  ['INV-2001', 'Meenakshi Textiles', '+1 202 555 0101', 0, 30, 64250], ['INV-2002', 'Orchid Furnishings Pvt. Ltd.', '+1 202 555 0111', 3, 15, 118900.5],
  ['INV-2003', 'Coastal Spice Traders', '+1 202 555 0102', 8, 45, 32400], ['INV-2004', 'Nilgiri Outdoor Gear', '', 15, 30, 57800],
];
const cell = (value, extra) => ({ value, type: value instanceof Date ? Date : typeof value === 'number' ? Number : String, ...(value instanceof Date && { format: 'dd/mm/yyyy' }), ...extra });
await writeExcel([
  [cell('Outstanding invoices - November 2026')], [],
  ['Invoice No.', 'Customer Name', 'Mobile No', 'Invoice Date', 'Credit Days', 'Total Amount (INR)'].map((v) => cell(v, { fontWeight: 'bold' })),
  ...excel.map(([n, c, p, d, t, a]) => [n, c, p, day(d), t, a].map((v) => cell(v))),
  [cell('Total'), null, null, null, null, cell(excel.reduce((s, r) => s + r[5], 0))],
]).toFile(out('invoices.xlsx'));

// 2. CSV with different column names, and one deliberate mistake
writeFileSync(out('invoices.csv'), [
  'Bill No,Party Name,Bill Date,Due Date,Amount',
  'B/301,"Orchid Furnishings Private Limited",05-11-2026,20-11-2026,"₹45,000.00"',
  'B/302,Rainbow Stationers,12 Nov 2026,12 Dec 2026,"Rs. 8,750"',
  'B/303,Himadri Tea House,31-02-2026,,"12,300"',
  'B/304,Lotus Dental Clinic,2026-11-18,,"1,02,600.75"', '',
].join('\n'));

// 3. PDF report with a table over two pages
{
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  const columns = [['Invoice No', 50], ['Date', 130], ['Client', 205], ['Due Date', 375], ['Amount (INR)', 460]];
  const names = ['Bright Path School', 'Velocity Bike Works', 'Banyan Tree Events & Exhibitions', 'Kaveri Print Studio'];
  let y;
  const head = () => { doc.font('Helvetica-Bold').fontSize(10); columns.forEach(([t, x]) => doc.text(t, x, y, { lineBreak: false })); y += 22; doc.font('Helvetica'); };
  doc.fontSize(16).text('Sales Register', 50, 50); y = 90; head();
  let total = 0;
  for (let i = 0; i < 40; i++) {
    if (y > 760) { doc.addPage(); y = 50; head(); }
    const amount = 12500 + i * 1375.25; total += amount;
    [`SR-${501 + i}`, dmy(day(i % 28)), names[i % 4], dmy(day((i % 28) + 30))].forEach((t, c) => doc.text(t, columns[c][1], y, { lineBreak: false }));
    doc.text(inr(amount), 455, y, { width: 75, align: 'right', lineBreak: false }); y += 19;
  }
  doc.font('Helvetica-Bold').text('Total', 205, y, { lineBreak: false }).text(inr(total), 445, y, { width: 85, align: 'right', lineBreak: false });
  await finish(doc, 'invoices-report.pdf');
}

// 4. PDF of one invoice
{
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  doc.fontSize(22).text('TAX INVOICE', 50, 50).fontSize(11).text('Sunrise Office Supplies', 50, 80);
  doc.text('Invoice No: TI-7781', 360, 80).text('Invoice Date: 14 Nov 2026', 360, 98).text('Payment Terms: Net 21', 360, 116);
  doc.text('Bill To:', 50, 150).text('Silver Oak Residency', 50, 168).text('Phone: +1 202 555 0119', 50, 186);
  [['Item', 'Qty', 'Rate', 'Amount'], ['Desk organiser', '40', '650.00', '26,000.00'], ['Whiteboard', '6', '3,200.00', '19,200.00']]
    .forEach((r, i) => r.forEach((t, c) => doc.text(t, [50, 260, 340, 460][c], 235 + i * 22)));
  doc.text('Subtotal', 340, 320).text('45,200.00', 460, 320).text('GST 18%', 340, 340).text('8,136.00', 460, 340).text('Grand Total', 340, 362).text('53,336.00', 460, 362);
  await finish(doc, 'single-invoice.pdf');
}

// 5. Bank statement for reconciliation
writeFileSync(out('bank-statement.csv'), [
  'Txn Date,Narration,Debit,Credit',
  '02/12/2026,NEFT MEENAKSHI TEXTILES INV-2001,,64250.00',
  '03/12/2026,UPI/COASTAL SPICE TRADERS/PAYMENT,,32400.00',
  '04/12/2026,OFFICE RENT,25000.00,',
  '05/12/2026,IMPS INV2002 PART PAYMENT,,50000.00',
  '08/12/2026,CASH DEPOSIT,,57800.00',
  '09/12/2026,NEFT UNKNOWN SENDER,,999.00', '',
].join('\n'));
