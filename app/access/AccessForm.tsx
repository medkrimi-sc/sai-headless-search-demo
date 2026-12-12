'use client';

import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';

export default function AccessForm() {
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/access/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, next: params.get('next') || '/' }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        window.location.assign(data.next || '/');
        return;
      }
      setError(data.error || 'Access denied.');
    } catch {
      setError('Could not reach the server. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="access-card" onSubmit={submit}>
      <div className="settings-eyebrow">SitecoreAI Search Sandbox</div>
      <h1 className="access-title">Sign in to the demo</h1>
      <p className="settings-subtitle">Enter your work email to continue.</p>
      <label htmlFor="access-email" className="access-label">
        Work email
      </label>
      <input
        id="access-email"
        type="email"
        autoComplete="email"
        required
        autoFocus
        placeholder="you@sitecore.com"
        className="settings-input"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      {error && (
        <p className="access-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn-primary-dark access-submit" disabled={busy || !email.trim()}>
        {busy ? 'Checking…' : 'Continue'}
      </button>
    </form>
  );
}
