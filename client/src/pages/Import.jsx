import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, day, money, plural, useSession } from '../lib.jsx';

const KINDS = {
  invoices: { tab: 'Invoices', title: 'Choose an invoice file', text: 'A PDF, Excel or CSV report with invoice numbers, dates, customers and amounts. A PDF of one invoice works too.' },
  payments: { tab: 'Bank payments', title: 'Choose a bank statement', text: 'A PDF, Excel or CSV statement with dates, references and money received. Payments are matched to unpaid invoices.' },
};
const LABEL = { add: 'New', skip: 'Skip', fix: 'Fix in file', conflict: 'Amount changed', apply: 'Matched', suggest: 'Possible match', unmatched: 'No match' };
const HOW = { number: 'Invoice number found', customer: 'Same customer and amount', amount: 'Only the amount matches, so please check' };
const DUE = { file: '', terms: 'from the terms', default: 'from default terms' };

export default function Import() {
  const { say } = useSession();
  const [kind, setKind] = useState('invoices');
  const [file, setFile] = useState(null);
  const [rows, setRows] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  const reset = (k = kind) => { setKind(k); setRows(null); setResult(null); setError(''); setFile(null); };
  const read = async (f) => {
    if (!f || busy) return;
    setBusy(true); setError(''); setResult(null); setRows(null); setFile(f);
    try {
      const { rows: found } = await api(`/imports/${kind}/read`, { method: 'POST', file: f });
      setRows(found);
      setPicked(new Set(found.flatMap((r, i) => (r.action === 'add' || r.action === 'apply' ? [i] : []))));
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const save = async () => {
    setBusy(true); setError('');
    const chosen = rows.filter((_, i) => picked.has(i));
    try {
      const body = { rows: kind === 'invoices' ? chosen.map((invoice) => ({ update: invoice.action === 'conflict', invoice })) : chosen };
      const r = await api(`/imports/${kind}/save`, { method: 'POST', body });
      setResult(r); setRows(null);
      say(kind === 'invoices' ? `${plural(r.added, 'invoice')} added.` : `${plural(r.added, 'payment')} recorded.`);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const usable = (r) => ['add', 'conflict', 'apply', 'suggest'].includes(r.action);
  const toggle = (i) => setPicked((p) => { const n = new Set(p); if (!n.delete(i)) n.add(i); return n; });
  const total = rows?.reduce((s, r, i) => s + (picked.has(i) ? r.amount : 0), 0);

  return (
    <>
      <div className="headline"><h1>Import</h1></div>
      <div className="segments" role="group" aria-label="What to import">
        {Object.entries(KINDS).map(([k, v]) => <button key={k} aria-pressed={kind === k} disabled={busy} onClick={() => reset(k)}>{v.tab}</button>)}
      </div>
      {!rows && !result && (
        <label className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); read(e.dataTransfer.files[0]); }}>
          <input type="file" accept=".pdf,.xlsx,.csv" disabled={busy} onChange={(e) => { read(e.target.files[0]); e.target.value = ''; }} />
          <b>{busy ? `Reading ${file?.name}…` : KINDS[kind].title}</b><span>{KINDS[kind].text}</span><small>You'll check everything before it is saved. Up to 10 MB.</small>
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {rows && (<>
        <p>Found {plural(rows.length, kind === 'invoices' ? 'invoice' : 'payment')} in <b>{file.name}</b>. Untick anything you don't want.</p>
        <div className="table"><table>
          <thead><tr><th><span className="hidden">Include</span></th>
            {kind === 'invoices' ? <><th>Invoice</th><th>Customer</th><th>Issued</th><th>Due</th></> : <><th>Date</th><th>Reference</th><th>Invoice</th></>}
            <th className="num">Amount</th><th>Result</th></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={i} className={usable(r) ? '' : 'faded'}>
              <td><input type="checkbox" aria-label={`Include row ${r.line}`} disabled={!usable(r)} checked={picked.has(i)} onChange={() => toggle(i)} /></td>
              {kind === 'invoices'
                ? <><td>{r.number || '–'}</td><td>{r.customer || '–'}</td><td className="keep">{day(r.issueDate) || '–'}</td><td className="keep">{day(r.dueDate) || '–'}<small>{DUE[r.dueFrom]}</small></td></>
                : <><td className="keep">{day(r.date) || '–'}</td><td>{r.reference || '–'}</td><td>{r.invoiceNumber || '–'}<small>{r.customerName}</small></td></>}
              <td className="num">{r.amount ? money(r.amount) : '–'}{r.savedAmount && <small>was {money(r.savedAmount)}</small>}</td>
              <td><span className={`status ${r.action}`}>{LABEL[r.action]}</span><small>{r.problems.join('. ') || HOW[r.how] || r.note}{r.partial && `. Part payment of the ${money(r.balance)} balance`}</small></td>
            </tr>
          ))}</tbody>
        </table></div>
        <div className="bulk"><span><b>{picked.size} selected</b>, {money(total)}</span>
          <span><button className="ghost" onClick={() => reset()}>Cancel</button> <button className="light" disabled={!picked.size || busy} onClick={save}>{busy ? 'Saving…' : kind === 'invoices' ? 'Save invoices' : 'Record payments'}</button></span></div>
      </>)}
      {result && (
        <div className="empty"><h2>{kind === 'invoices' ? `${plural(result.added, 'invoice')} added` : `${plural(result.added, 'payment')} recorded`}{result.updated ? `, ${result.updated} updated` : ''}</h2>
          {result.skipped.length > 0 && <ul>{result.skipped.map((s, i) => <li key={i}>{s}</li>)}</ul>}
          <Link className="button primary" to="/invoices">See invoices</Link> <button onClick={() => reset()}>Import another file</button></div>
      )}
    </>
  );
}
