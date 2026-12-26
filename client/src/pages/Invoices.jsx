import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, day, DELIVERY, Dialog, Field, Form, inputDate, Loading, money, phoneText, plural, Status, time, toPaise, useData, useSession } from '../lib.jsx';

const FILTERS = [['all', 'All'], ['unpaid', 'Unpaid'], ['overdue', 'Overdue'], ['paid', 'Paid']];
const canRemind = (i) => i.status !== 'paid' && i.customer.phone && !i.customer.optedOut;

export default function Invoices() {
  const { say } = useSession();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || 'all';
  const q = params.get('q') || '';
  const page = Number(params.get('page')) || 1;
  const [search, setSearch] = useState(q);
  const { data, error, reload } = useData(`/invoices?${new URLSearchParams({ status, q, page })}`);
  const [picked, setPicked] = useState(new Set());
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [sending, setSending] = useState(null);

  const go = (next) => {
    setPicked(new Set());
    setParams(Object.fromEntries(Object.entries({ status, q, ...next }).filter(([k, v]) => v && !(k === 'status' && v === 'all'))));
  };
  useEffect(() => setSearch(q), [q]);
  useEffect(() => {
    if (search === q) return undefined;
    const t = setTimeout(() => go({ q: search }), 300);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line

  const rows = data?.invoices || [];
  const ready = rows.filter(canRemind);
  const toggle = (id) => setPicked((p) => { const n = new Set(p); if (!n.delete(id)) n.add(id); return n; });
  const chosen = rows.filter((i) => picked.has(i.id));

  return (
    <>
      <div className="headline"><h1>Invoices</h1><button className="primary" onClick={() => setAdding(true)}>Add invoice</button></div>
      <div className="filters">
        <div className="segments" role="group" aria-label="Show">
          {FILTERS.map(([v, t]) => <button key={v} aria-pressed={status === v} onClick={() => go({ status: v })}>{t}</button>)}
        </div>
        <input type="search" aria-label="Search by number or customer" placeholder="Number or customer" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {!data || error ? <Loading error={error} /> : rows.length === 0 ? <p className="muted">No invoices match.</p> : (
        <div className="table"><table>
          <thead><tr>
            <th><input type="checkbox" aria-label="Select all that can be reminded" disabled={!ready.length} checked={ready.length > 0 && ready.every((i) => picked.has(i.id))}
              onChange={(e) => setPicked(new Set(e.target.checked ? ready.map((i) => i.id) : []))} /></th>
            <th>Invoice</th><th>Customer</th><th>Due</th><th>Status</th><th className="num">Balance</th><th>Last reminder</th>
          </tr></thead>
          <tbody>{rows.map((i) => (
            <tr key={i.id} className={picked.has(i.id) ? 'picked' : ''}>
              <td><input type="checkbox" aria-label={`Select ${i.number}`} disabled={!canRemind(i)} checked={picked.has(i.id)} onChange={() => toggle(i.id)} /></td>
              <td><button className="link" onClick={() => setOpen(i.id)}>{i.number}</button></td>
              <td>{i.customer.name}{!i.customer.phone && i.status !== 'paid' && <small>No WhatsApp number</small>}{i.customer.optedOut && <small>Reminders off</small>}</td>
              <td className="keep">{day(i.dueDate)}</td><td><Status invoice={i} /></td>
              <td className="num">{money(i.balance)}{i.paid > 0 && i.balance > 0 && <small>of {money(i.amount)}</small>}</td>
              <td className="keep">{i.lastReminderAt ? time(i.lastReminderAt) : <span className="muted">Never</span>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {data && data.pages > 1 && (
        <div className="pages"><button disabled={page <= 1} onClick={() => go({ page: page - 1 })}>Previous</button><span>Page {page} of {data.pages}</span>
          <button disabled={page >= data.pages} onClick={() => go({ page: page + 1 })}>Next</button></div>
      )}
      {chosen.length > 0 && (
        <div className="bulk"><span><b>{plural(chosen.length, 'invoice')}</b>, {money(chosen.reduce((s, i) => s + i.balance, 0))}</span>
          <button className="light" onClick={() => setSending(chosen)}>Send {plural(chosen.length, 'reminder')}</button></div>
      )}
      {adding && <AddInvoice onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); say('Invoice added.'); }} />}
      {open && <Details id={open} onClose={() => setOpen(null)} onChanged={reload} onRemind={(i) => { setOpen(null); setSending([i]); }} />}
      {sending && <Send invoices={sending} onClose={() => { setSending(null); setPicked(new Set()); reload(); }} />}
    </>
  );
}

function AddInvoice({ onClose, onSaved }) {
  const { merchant } = useSession();
  return (
    <Dialog title="Add invoice" onClose={onClose}>
      <Form submit="Add invoice" onSubmit={async (v) => {
        await api('/invoices', { method: 'POST', body: { ...v, dueDate: v.dueDate || null, amount: toPaise(v.amount) } });
        onSaved();
      }}>
        <div className="pair"><Field label="Invoice number" name="number" required maxLength={60} /><Field label="Amount (₹)" name="amount" inputMode="decimal" required /></div>
        <Field label="Customer" name="customer" required maxLength={120} />
        <Field label="WhatsApp number" name="phone" type="tel" hint="Optional. Only add people who agreed to get messages." />
        <div className="pair"><Field label="Invoice date" name="issueDate" type="date" defaultValue={inputDate()} required />
          <Field label="Due date" name="dueDate" type="date" hint={`Leave empty to use the customer's terms, or ${merchant.termsDays} days.`} /></div>
      </Form>
    </Dialog>
  );
}

function Details({ id, onClose, onChanged, onRemind }) {
  const { say } = useSession();
  const { data: i, error, reload } = useData(`/invoices/${id}`);
  const [sure, setSure] = useState(false);
  const remove = async () => {
    try {
      await api(`/invoices/${id}`, { method: 'DELETE' });
      onChanged();
      onClose();
      say(`Invoice ${i.number} deleted.`);
    } catch (e) { say(e.message); }
  };
  return (
    <Dialog side title={i ? `Invoice ${i.number}` : 'Invoice'} onClose={onClose}>
      {!i ? <Loading error={error} /> : (<>
        <p className="big">{money(i.balance)} <Status invoice={i} /></p>
        <dl className="facts">
          <div><dt>Customer</dt><dd>{i.customer.name}<small>{phoneText(i.customer.phone) || 'No WhatsApp number'}</small></dd></div>
          <div><dt>Invoice total</dt><dd>{money(i.amount)}</dd></div>
          <div><dt>Issued</dt><dd>{day(i.issueDate)}</dd></div><div><dt>Due</dt><dd>{day(i.dueDate)}</dd></div>
        </dl>
        {canRemind(i) && <button className="primary" onClick={() => onRemind(i)}>Send a reminder</button>}
        {i.balance > 0 && (<>
          <h3>Record a payment</h3>
          <Form key={i.balance} submit="Record payment" onSubmit={async (v) => {
            await api(`/invoices/${id}/payments`, { method: 'POST', body: { ...v, amount: toPaise(v.amount) } });
            await reload();
            onChanged();
          }}>
            <div className="pair"><Field label="Amount (₹)" name="amount" inputMode="decimal" defaultValue={i.balance / 100} required /><Field label="Date" name="date" type="date" defaultValue={inputDate()} required /></div>
            <Field label="Reference" name="reference" placeholder="UPI, cheque or bank reference" />
          </Form>
        </>)}
        {i.payments.length > 0 && <><h3>Payments</h3><ul className="log">{i.payments.map((p, n) => <li key={n}><span>{day(p.date)}<small>{p.reference}</small></span><b>{money(p.amount)}</b></li>)}</ul></>}
        {i.reminders.length > 0 && <><h3>Reminders</h3><ul className="log">{i.reminders.map((r) => <li key={r.id}><span>{time(r.at)}<small>{r.error}</small></span><span className={`tick ${r.status}`}>{DELIVERY[r.status]}</span></li>)}</ul></>}
        <div className="danger">{sure
          ? <><p>Delete this invoice with its payments and reminders? This can't be undone.</p><button className="delete" onClick={remove}>Delete</button> <button onClick={() => setSure(false)}>Keep it</button></>
          : <button className="link" onClick={() => setSure(true)}>Delete invoice</button>}</div>
      </>)}
    </Dialog>
  );
}

function Send({ invoices, onClose }) {
  const { merchant } = useSession();
  const { data: preview, error: previewError } = useData(`/reminders/preview/${invoices[0].id}`);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (ids, again) => {
    setBusy(true);
    setError('');
    try {
      setResult(await api('/reminders', { method: 'POST', body: { invoiceIds: ids, again } }));
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const problems = result?.results.filter((r) => r.result !== 'sent') || [];
  const recent = problems.filter((r) => r.reason === 'Reminded in the last 24 hours').map((r) => invoices.find((i) => i.number === r.invoice)?.id).filter(Boolean);
  return (
    <Dialog title={result ? 'Reminders' : `Send ${plural(invoices.length, 'reminder')}`} onClose={onClose}>
      {!result ? (<>
        <p>{invoices.length === 1 ? `${invoices[0].customer.name} will get this message:` : `Each customer gets a message like this one, for ${invoices[0].customer.name}:`}</p>
        {preview ? <blockquote className="bubble">{preview.text}</blockquote> : <Loading error={previewError} />}
        {!merchant.whatsappLive && <p className="muted">Demo mode: this is simulated.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions"><button className="primary" disabled={busy || !preview} onClick={() => send(invoices.map((i) => i.id), false)}>{busy ? 'Sending…' : `Send ${plural(invoices.length, 'reminder')}`}</button></div>
      </>) : (<>
        <p className="big">{plural(result.sent, 'reminder')} {merchant.whatsappLive ? 'sent' : 'simulated'}</p>
        {problems.length > 0 && <ul className="log">{problems.map((r) => <li key={r.invoice}><span>{r.invoice}</span><span>{r.reason}</span></li>)}</ul>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions"><button className="primary" onClick={onClose}>Done</button>
          {recent.length > 0 && <button disabled={busy} onClick={() => send(recent, true)}>Remind {recent.length === 1 ? 'this one' : `these ${recent.length}`} again anyway</button>}</div>
      </>)}
    </Dialog>
  );
}
