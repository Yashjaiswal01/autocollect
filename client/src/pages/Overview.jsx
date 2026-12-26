import { Link } from 'react-router-dom';
import { Loading, money, plural, useData } from '../lib.jsx';

export default function Overview() {
  const { data: o, error } = useData('/overview');
  if (!o) return <Loading error={error} />;
  if (!o.invoices)
    return (
      <div className="empty"><h1>Add your first invoices</h1><p>Import a PDF, Excel or CSV report, or type one in.</p>
        <Link className="button primary" to="/import">Import a file</Link> <Link className="button" to="/invoices">Add one by hand</Link></div>
    );
  return (
    <>
      <div className="headline">
        <div><h1>{money(o.overdue)} overdue</h1><p>of {money(o.outstanding)} still to be paid</p></div>
        <Link className="button primary" to="/invoices?status=overdue">Send reminders</Link>
      </div>

      <section aria-labelledby="age">
        <h2 id="age">How late is the money?</h2>
        {o.outstanding > 0 && <div className="ageing" aria-hidden="true">{o.ageing.map((a, i) => a.amount > 0 && <i key={a.label} className={`age${i}`} style={{ flexGrow: a.amount }} />)}</div>}
        <dl className="ageing-key">
          {o.ageing.map((a, i) => <div key={a.label}><dt><i className={`age${i}`} />{a.label}</dt><dd>{money(a.amount)}</dd><small>{plural(a.count, 'invoice')}</small></div>)}
        </dl>
      </section>

      <div className="columns">
        <section aria-labelledby="who">
          <h2 id="who">Who to follow up with</h2>
          {o.customers.length === 0 ? <p className="muted">Nobody is late. Nice.</p> : (
            <ul className="owed">
              {o.customers.map((c) => (
                <li key={c.id}><Link to={`/invoices?status=overdue&q=${encodeURIComponent(c.name)}`}>{c.name}</Link>
                  <span className="muted">{plural(c.invoices, 'invoice')}, oldest {plural(c.oldest, 'day')} late</span><b>{money(c.overdue)}</b></li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="month">
          <h2 id="month">Cash coming in</h2>
          <dl className="facts">
            <div><dt>Collected this month</dt><dd>{money(o.collected)}</dd></div>
            <div><dt>Due in the next 7 days</dt><dd>{money(o.dueSoon)}</dd></div>
          </dl>
          {o.noPhone > 0 && <p>{plural(o.noPhone, 'late invoice')} can't be reminded, because the customer has no WhatsApp number. <Link to="/customers">Add numbers</Link></p>}
        </section>
      </div>
    </>
  );
}
