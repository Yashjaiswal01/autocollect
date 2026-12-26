import { useEffect, useState } from 'react';
import { api, Field, Form } from '../lib.jsx';

export default function SignIn({ onDone }) {
  const [creating, setCreating] = useState(false);
  const [demo, setDemo] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => void api('/auth/options').then((o) => setDemo(o.demo), () => {}), []);
  const openDemo = () => api('/auth/demo', { method: 'POST' }).then(onDone, (e) => setError(e.message));
  return (
    <main className="signin">
      <section>
        <strong className="brand">AutoCollect</strong>
        <h1>Know who owes you, and remind them on WhatsApp.</h1>
        <p>Import invoices from PDF, Excel or CSV, match bank payments, and send polite reminders to everyone who is late.</p>
        {demo && <button className="light" onClick={openDemo}>Open the demo business</button>}
        {error && <p role="alert">{error}</p>}
      </section>
      <div className="signin-form">
        <h2>{creating ? 'Create an account' : 'Sign in'}</h2>
        <Form key={creating} submit={creating ? 'Create account' : 'Sign in'}
          onSubmit={async (body) => onDone(await api(creating ? '/auth/register' : '/auth/login', { method: 'POST', body }))}>
          {creating && <Field label="Business name" name="business" required autoComplete="organization" />}
          <Field label="Email" name="email" type="email" required autoComplete="email" />
          <Field label="Password" name="password" type="password" required minLength={creating ? 8 : undefined}
            autoComplete={creating ? 'new-password' : 'current-password'} hint={creating ? 'At least 8 characters.' : undefined} />
        </Form>
        <button className="link" onClick={() => setCreating(!creating)}>{creating ? 'I already have an account' : 'Create an account'}</button>
      </div>
    </main>
  );
}
