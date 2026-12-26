/*
 * Read invoices or payments from a PDF, Excel or CSV file.
 *
 * Every format is first turned into a grid of cells. Then the header row is
 * found by its column names, so reports from different software all work.
 * A PDF without a table is read as a single invoice, using its labels.
 */
import { parse as parseCsv } from 'csv-parse/sync';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import readExcel from 'read-excel-file/node';
import { parseDate, parseMoney, parsePhone, termsToDays } from './values.js';

export class ExtractError extends Error {}

const COLUMNS = {
  number: /^(invoice|inv|bill|voucher)( ?(no|number|num|id|ref|#))?$|^document (no|number)$/,
  customer: /^(customer|client|party|buyer|debtor|account)( name)?$|^(bill(ed)? to|name|payer|from)$/,
  phone: /^(customer )?(phone|mobile|whatsapp|contact)( (no|number))?$/,
  issueDate: /^(invoice |inv |bill |issue |issued |voucher )?date$|^issued( on)?$/,
  dueDate: /^(payment )?due( date| on| by)?$/,
  terms: /^(payment |credit )?(terms|days|period)( days)?$/,
  amount: /^(invoice |inv |bill |total |grand |net )?(amount|total|value)( due| inr| rs)?$|^balance( due)?$/,
  paidDate: /^(payment |transaction |txn |value |paid )date$|^date$/,
  received: /^(amount )?(received|paid|credit)( amount)?$|^(credit |deposit |payment |paid )?amount( received| paid| inr| rs)?$|^deposits?$/,
  reference: /^(reference|ref|narration|description|remarks|details|particulars|utr)( (no|number))?$|^(transaction|txn|utr|payment) (id|ref|no|number)$/,
};
const FIELDS = {
  invoices: { use: ['number', 'customer', 'phone', 'issueDate', 'dueDate', 'terms', 'amount'], need: ['number', 'amount'] },
  payments: { use: ['received', 'paidDate', 'reference', 'number', 'customer'], need: ['received', 'paidDate'] },
};
const label = (cell) => String(cell ?? '').toLowerCase().replace(/₹/g, ' inr ').replace(/[^a-z0-9# ]/g, ' ').replace(/\s+/g, ' ').trim();

function matchHeader(row, kind) {
  const { use, need } = FIELDS[kind];
  const map = {};
  row.forEach((cell, i) => {
    const text = label(cell);
    const field = text && use.find((f) => !(f in map) && COLUMNS[f].test(text));
    if (field) map[field] = i;
  });
  return need.every((f) => f in map) && Object.keys(map).length >= 3 ? map : null;
}

function fromGrid(grid, kind) {
  const at = grid.findIndex((row) => matchHeader(row, kind));
  if (at < 0) return null;
  const map = matchHeader(grid[at], kind);
  const rows = [];
  for (let i = at + 1; i < grid.length; i++) {
    const row = grid[i];
    if (matchHeader(row, kind)) continue; // header repeated on a new page
    const raw = Object.fromEntries(Object.entries(map).map(([f, c]) => [f, row[c] ?? '']));
    const filled = Object.values(raw).filter((v) => String(v).trim()).length;
    const isTotal = row.some((c) => /^(grand |sub ?)?total\b/i.test(String(c ?? '').trim()));
    if (filled < 2 || isTotal) continue;
    if (kind === 'payments' && !parseMoney(raw.received) && !/[a-z]/i.test(raw.received)) continue; // money going out
    rows.push({ line: i + 1, raw });
  }
  return rows;
}

// ---- One reader for each file type ----

function csvGrid(buffer) {
  const text = buffer.toString('utf8');
  const first = text.split(/\r?\n/).slice(0, 15).join('\n');
  const delimiter = [',', ';', '\t', '|'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  return parseCsv(text, { bom: true, delimiter, relax_column_count: true, skip_empty_lines: false, trim: true });
}

async function excelGrids(buffer) {
  const sheets = await readExcel(buffer);
  return sheets.map((s) => s.data);
}

async function pdfLines(buffer) {
  const task = getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, verbosity: 0, useSystemFonts: true });
  try {
    const doc = await task.promise;
    if (doc.numPages > 100) throw new ExtractError('This PDF has more than 100 pages. Split it into smaller files.');
    const lines = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const { items } = await (await doc.getPage(p)).getTextContent();
      const words = items.filter((i) => i.str?.trim())
        .map((i) => ({ text: i.str, x: i.transform[4], y: i.transform[5], end: i.transform[4] + i.width, size: Math.abs(i.transform[3]) || 10 }))
        .sort((a, b) => b.y - a.y || a.x - b.x);
      let line = null;
      const page = [];
      for (const w of words) {
        if (!line || Math.abs(line.y - w.y) > w.size * 0.4) page.push((line = { y: w.y, words: [] }));
        line.words.push(w);
      }
      for (const l of page) {
        // Join words that are close together into cells
        const cells = [];
        for (const w of l.words.sort((a, b) => a.x - b.x)) {
          const last = cells.at(-1);
          const gap = last ? w.x - last.end : Infinity;
          if (gap < w.size * 0.75) {
            last.text += (gap > w.size * 0.12 && !last.text.endsWith(' ') ? ' ' : '') + w.text;
            last.end = w.end;
          } else cells.push({ ...w });
        }
        lines.push(cells.map((c) => ({ ...c, text: c.text.replace(/\s+/g, ' ').trim() })));
      }
    }
    return lines;
  } finally {
    await task.destroy();
  }
}

// Put each cell under the header it overlaps, or the nearest one.
function pdfGrid(lines, kind) {
  let header = null;
  return lines.map((cells) => {
    if (matchHeader(cells.map((c) => c.text), kind)) header = cells;
    if (!header) return cells.map((c) => c.text);
    const row = header.map(() => '');
    for (const c of cells) {
      const distance = (h) => Math.max(0, h.x - c.end, c.x - h.end) || -(Math.min(h.end, c.end) - Math.max(h.x, c.x)) / 1000;
      const best = header.reduce((a, h, i) => (distance(h) < distance(header[a]) ? i : a), 0);
      row[best] = row[best] ? `${row[best]} ${c.text}` : c.text;
    }
    return row;
  });
}

const LABELS = {
  number: /^(?:tax )?(?:invoice|bill) ?(?:no|number|#)\.? ?[:#-]? *(.*)$/i,
  issueDate: /^(?:invoice |bill |issue )?date ?[:-]? *(.*)$/i,
  dueDate: /^(?:payment )?due (?:date|on|by) ?[:-]? *(.*)$/i,
  terms: /^(?:payment |credit )?terms ?[:-]? *(.*)$/i,
  phone: /^(?:phone|mobile|contact|whatsapp)(?: ?(?:no|number))?\.? ?[:-]? *(.*)$/i,
  customer: /^(?:bill(?:ed)? to|customer|client|buyer)(?: name)? ?[:-]? *(.*)$/i,
  amount: /^(?:grand total|total(?: amount)?(?: due| payable)?|amount (?:due|payable)|balance due)(?: \(?(?:inr|rs\.?|₹)\)?)? ?[:-]? *(.*)$/i,
};
function singleInvoice(lines) {
  const raw = {};
  lines.forEach((cells, i) =>
    cells.forEach((cell, j) => {
      for (const [field, pattern] of Object.entries(LABELS)) {
        const match = pattern.exec(cell.text);
        if (!match) continue;
        // The value is after the label, in the next cell, or on the line below
        const below = lines[i + 1]?.find((c) => Math.abs(c.x - cell.x) < 25)?.text;
        const value = match[1] || (field === 'customer' ? below : cells[j + 1]?.text || below) || '';
        // Totals come last and the largest label wins, so later totals replace earlier ones
        if (value && (field === 'amount' ? parseMoney(value) !== null : !raw[field])) raw[field] = value;
        break;
      }
    })
  );
  return raw.number && raw.amount ? [{ line: 1, raw }] : null;
}

// ---- Check every value and explain what is wrong ----

function cleanInvoice({ line, raw }) {
  const problems = [];
  const text = (f) => String(raw[f] ?? '').trim();
  const out = { line, number: text('number'), customer: text('customer'), terms: termsToDays(raw.terms) };
  if (!out.number) problems.push('Invoice number is missing');
  if (!out.customer) problems.push('Customer is missing');
  out.amount = parseMoney(raw.amount);
  if (out.amount === null || out.amount <= 0) problems.push(`Amount "${text('amount')}" is not valid`);
  out.issueDate = parseDate(raw.issueDate);
  if (!out.issueDate) problems.push(text('issueDate') ? `Date "${text('issueDate')}" is not valid` : 'Invoice date is missing');
  out.dueDate = parseDate(raw.dueDate);
  if (text('dueDate') && !out.dueDate) problems.push(`Due date "${text('dueDate')}" is not valid`);
  if (out.dueDate && out.issueDate && out.dueDate < out.issueDate) problems.push('Due date is before the invoice date');
  const phone = parsePhone(raw.phone);
  out.phone = phone || '';
  if (phone === null) out.note = `Phone "${text('phone')}" was skipped because it is not valid`;
  return { ...out, problems };
}
function cleanPayment({ line, raw }) {
  const problems = [];
  const text = (f) => String(raw[f] ?? '').trim();
  const amount = parseMoney(raw.received);
  const date = parseDate(raw.paidDate);
  if (amount === null || amount <= 0) problems.push(`Amount "${text('received')}" is not valid`);
  if (!date) problems.push(`Date "${text('paidDate')}" is not valid`);
  return { line, amount, date, reference: text('reference'), number: text('number'), customer: text('customer'), problems };
}

export async function extract(buffer, filename, kind) {
  const type = filename.toLowerCase().split('.').pop();
  let rows = null;
  try {
    if (type === 'csv') rows = fromGrid(csvGrid(buffer), kind);
    else if (type === 'xlsx') {
      for (const grid of await excelGrids(buffer)) if ((rows = fromGrid(grid, kind))) break;
    } else if (type === 'pdf') {
      const lines = await pdfLines(buffer);
      if (!lines.length) throw new ExtractError('This PDF has no readable text. It may be a scan, so export it from your software instead.');
      rows = fromGrid(pdfGrid(lines, kind), kind);
      if (!rows && kind === 'invoices') rows = singleInvoice(lines);
    } else throw new ExtractError('Choose a PDF, Excel (.xlsx) or CSV file.');
  } catch (e) {
    if (e instanceof ExtractError) throw e;
    throw new ExtractError('This file could not be opened. It may be damaged, password-protected or saved in another format.');
  }
  if (!rows) {
    throw new ExtractError(kind === 'invoices'
      ? 'No invoices found. The file needs columns for the invoice number, date, customer and amount.'
      : 'No payments found. The file needs columns for the date, amount and reference.');
  }
  if (!rows.length) throw new ExtractError('The file has column names but no rows below them.');
  if (rows.length > 2000) throw new ExtractError('The file has more than 2,000 rows. Split it into smaller files.');
  return rows.map(kind === 'invoices' ? cleanInvoice : cleanPayment);
}
