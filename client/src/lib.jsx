import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export async function api(path, { method = 'GET', body, file } = {}) {
  const options = { method, headers: {} };
  if (file) {
    options.body = new FormData();
    options.body.append('file', file);
  } else if (body) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api${path}`, options);
  } catch {
    throw new Error('The server could not be reached. Check that it is running.');
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.status === 401 && !path.startsWith('/auth')) window.dispatchEvent(new Event('signed-out'));
  if (!res.ok) throw new Error(data?.error || 'Something went wrong. Please try again.');
  return data;
}

// Load data for a page. An older answer never replaces a newer one.
export function useData(path) {
  const [state, setState] = useState({ data: null, error: '' });
  const latest = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const data = await api(path);
      if (mine === latest.current) setState({ data, error: '' });
    } catch (e) {
      if (mine === latest.current) setState((s) => ({ ...s, error: e.message }));
    }
  }, [path]);
  useEffect(() => {
    reload();
    return () => void latest.current++;
  }, [reload]);
  return { ...state, reload };
}

export const Session = createContext(null);
export const useSession = () => useContext(Session);

const whole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const exact = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export const money = (paise) => (paise % 100 ? exact : whole).format(paise / 100);
const dateFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const day = (d) => (d ? dateFormat.format(new Date(d)) : '');
const timeFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const time = (d) => timeFormat.format(new Date(d));
export const plural = (n, word) => `${n.toLocaleString('en-IN')} ${word}${n === 1 ? '' : 's'}`;
export const inputDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const toPaise = (text) => Math.round(Number(String(text).replace(/[₹,\s]/g, '')) * 100);
export const phoneText = (p) => (!p ? '' : p.startsWith('91') && p.length === 12 ? `+91 ${p.slice(2, 7)} ${p.slice(7)}` : p.length === 11 && p[0] === '1' ? `+1 ${p.slice(1, 4)} ${p.slice(4, 7)} ${p.slice(7)}` : `+${p}`);

export function Status({ invoice: i }) {
  const text = i.status === 'overdue' ? `${plural(i.daysLate, 'day')} late` : { paid: 'Paid', partial: 'Part paid', open: 'Not due' }[i.status];
  const level = i.status !== 'overdue' ? i.status : i.daysLate > 60 ? 'late3' : i.daysLate > 30 ? 'late2' : 'late1';
  return <span className={`status ${level}`}>{text}</span>;
}
export const DELIVERY = { pending: 'Sending', sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Failed' };

export function Dialog({ title, onClose, children, side }) {
  const ref = useRef(null);
  useEffect(() => ref.current.showModal(), []);
  return (
    <dialog ref={ref} className={side ? 'side' : ''} onClose={onClose} onMouseDown={(e) => e.target === ref.current && ref.current.close()} aria-label={title}>
      <div className="dialog-body">
        <div className="dialog-head">
          <h2>{title}</h2>
          <button type="button" className="icon" aria-label="Close" onClick={() => ref.current.close()}>×</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

// A form that shows its own error and cannot be sent twice.
export function Form({ onSubmit, submit, children, extra }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSubmit(Object.fromEntries(new FormData(e.currentTarget)));
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  };
  return (
    <form onSubmit={send}>
      {children}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions"><button className="primary" disabled={busy}>{busy ? 'Please wait…' : submit}</button>{extra}</div>
    </form>
  );
}
export const Field = ({ label, hint, ...props }) => (
  <label className="field"><span>{label}</span><input {...props} />{hint && <small>{hint}</small>}</label>
);
export const Loading = ({ error }) => <p className={error ? 'error' : 'muted'} role={error ? 'alert' : 'status'}>{error || 'Loading…'}</p>;
