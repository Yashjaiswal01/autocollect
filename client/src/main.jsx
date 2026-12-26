import '@fontsource-variable/anek-latin/wght.css';
import './style.css';
import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { api, Dialog, Field, Form, Loading, Session } from './lib.jsx';
import Customers from './pages/Customers.jsx';
import Import from './pages/Import.jsx';
import Invoices from './pages/Invoices.jsx';
import Overview from './pages/Overview.jsx';
import Reminders from './pages/Reminders.jsx';
import SignIn from './pages/SignIn.jsx';

function App() {
  const [merchant, setMerchant] = useState(undefined);
  const [problem, setProblem] = useState('');
  const [settings, setSettings] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    // "Please sign in" is normal here; anything else is a real problem
    api('/auth/me').then(setMerchant, (e) => (e.message.startsWith('Please') ? setMerchant(null) : setProblem(e.message)));
    const out = () => setMerchant(null);
    window.addEventListener('signed-out', out);
    return () => window.removeEventListener('signed-out', out);
  }, []);
  const say = useCallback((text) => setNotice(text), []);
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  if (merchant === undefined) return <main className="lonely"><Loading error={problem} /></main>;
  if (!merchant) return <SignIn onDone={setMerchant} />;

  return (
    <Session.Provider value={{ merchant, say }}>
      <header className="top">
        <strong className="brand">AutoCollect</strong>
        <nav aria-label="Main">
          <NavLink to="/" end>Overview</NavLink><NavLink to="/invoices">Invoices</NavLink><NavLink to="/import">Import</NavLink>
          <NavLink to="/reminders">Reminders</NavLink><NavLink to="/customers">Customers</NavLink>
        </nav>
        <div className="account">
          <button className="link" onClick={() => setSettings(true)}>{merchant.business}</button>
          <button className="link" onClick={() => api('/auth/logout', { method: 'POST' }).then(() => setMerchant(null), (e) => say(e.message))}>Sign out</button>
        </div>
      </header>
      {!merchant.whatsappLive && <p className="demo">Demo mode: reminders are simulated, and no real WhatsApp messages are sent.</p>}
      <main>
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/invoices" element={<Invoices />} />
          <Route path="/import" element={<Import />} />
          <Route path="/reminders" element={<Reminders />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <div className="notice" role="status">{notice && <span>{notice}</span>}</div>
      {settings && (
        <Dialog title="Business settings" onClose={() => setSettings(false)}>
          <Form submit="Save" onSubmit={async (v) => {
            setMerchant(await api('/auth/me', { method: 'PATCH', body: { business: v.business, termsDays: Number(v.termsDays) } }));
            setSettings(false);
          }}>
            <Field label="Business name" name="business" defaultValue={merchant.business} required hint="Shown at the end of every reminder." />
            <Field label="Default payment terms (days)" name="termsDays" type="number" min="0" max="365" defaultValue={merchant.termsDays} required hint="Used when an invoice has no due date or terms. Existing invoices don't change." />
          </Form>
        </Dialog>
      )}
    </Session.Provider>
  );
}
createRoot(document.getElementById('root')).render(<BrowserRouter><App /></BrowserRouter>);
