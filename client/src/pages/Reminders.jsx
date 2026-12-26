import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { DELIVERY, Loading, phoneText, time, useData } from '../lib.jsx';

export default function Reminders() {
  const { data, error, reload } = useData('/reminders');
  // Webhooks arrive on the server, so check for new delivery updates
  useEffect(() => {
    const t = setInterval(() => !document.hidden && reload(), 4000);
    return () => clearInterval(t);
  }, [reload]);
  if (!data) return <Loading error={error} />;
  if (!data.reminders.length)
    return <div className="empty"><h1>No reminders yet</h1><p>Select late invoices and send them all a WhatsApp reminder.</p><Link className="button primary" to="/invoices?status=overdue">See overdue invoices</Link></div>;
  return (
    <>
      <div className="headline"><h1>Reminders</h1></div>
      {error && <p className="error" role="alert">{error}</p>}
      <dl className="counts">{['sent', 'delivered', 'read', 'failed'].map((s) => <div key={s}><dt>{s === 'sent' ? 'Waiting for delivery' : DELIVERY[s]}</dt><dd>{data.counts[s] || 0}</dd></div>)}</dl>
      <div className="table"><table>
        <thead><tr><th>Sent</th><th>Customer</th><th>Invoice</th><th>Message</th><th>Delivery</th></tr></thead>
        <tbody>{data.reminders.map((r) => (
          <tr key={r.id}><td className="keep">{time(r.at)}</td><td>{r.customer}<small className="keep">{phoneText(r.phone)}</small></td><td className="keep">{r.invoice}</td>
            <td className="message">{r.text}</td><td><span className={`tick ${r.status}`}>{DELIVERY[r.status]}</span><small>{r.error || (r.simulated && 'Simulated')}</small></td></tr>
        ))}</tbody>
      </table></div>
    </>
  );
}
