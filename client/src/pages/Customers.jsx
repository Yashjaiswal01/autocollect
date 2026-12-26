import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, Dialog, Field, Form, Loading, money, phoneText, useData, useSession } from '../lib.jsx';

export default function Customers() {
  const { merchant, say } = useSession();
  const { data, error, reload } = useData('/customers');
  const [edit, setEdit] = useState(null);
  if (!data) return <Loading error={error} />;
  return (
    <>
      <div className="headline"><h1>Customers</h1></div>
      {data.length === 0 ? <p className="muted">Customers appear here when you add or import invoices.</p> : (
        <div className="table"><table>
          <thead><tr><th>Customer</th><th>WhatsApp</th><th>Terms</th><th className="num">To be paid</th><th className="num">Overdue</th><th><span className="hidden">Edit</span></th></tr></thead>
          <tbody>{data.map((c) => (
            <tr key={c.id}><td><Link to={`/invoices?q=${encodeURIComponent(c.name)}`}>{c.name}</Link></td>
              <td className="keep">{phoneText(c.phone) || <span className="muted">Not added</span>}{c.optedOut && <small>Reminders off</small>}</td>
              <td className="keep">{c.termsDays ?? merchant.termsDays} days</td><td className="num">{money(c.outstanding)}</td><td className="num">{money(c.overdue)}</td>
              <td><button aria-label={`Edit ${c.name}`} onClick={() => setEdit(c)}>Edit</button></td></tr>
          ))}</tbody>
        </table></div>
      )}
      {edit && (
        <Dialog title={edit.name} onClose={() => setEdit(null)}>
          <Form submit="Save" onSubmit={async (v) => {
            await api(`/customers/${edit.id}`, { method: 'PATCH', body: { phone: v.phone, termsDays: v.termsDays === '' ? null : Number(v.termsDays), optedOut: !v.reminders } });
            setEdit(null);
            reload();
            say('Customer saved.');
          }}>
            <Field label="WhatsApp number" name="phone" type="tel" defaultValue={phoneText(edit.phone)} hint="10 digits, or start with + and the country code." />
            <Field label="Payment terms (days)" name="termsDays" type="number" min="0" max="365" defaultValue={edit.termsDays ?? ''} placeholder={String(merchant.termsDays)} hint="Used for new invoices without a due date." />
            <label className="check"><input type="checkbox" name="reminders" defaultChecked={!edit.optedOut} /> Send WhatsApp reminders to this customer</label>
          </Form>
        </Dialog>
      )}
    </>
  );
}
