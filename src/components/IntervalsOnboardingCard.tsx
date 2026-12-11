import { useState } from 'react';
import { AlertTriangle, ExternalLink, KeyRound, RefreshCw, Sparkles } from 'lucide-react';
import { api } from '../lib/api';

interface IntervalsOnboardingCardProps {
  displayName?: string;
  onConnected: () => void;
}

export function IntervalsOnboardingCard({
  displayName,
  onConnected,
}: IntervalsOnboardingCardProps) {
  const [athleteId, setAthleteId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = athleteId.trim();
    const key = apiKey.trim();
    if (!id || !key) {
      setError('Both Athlete ID and API Key are required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.saveConfig({ athleteId: id, apiKey: key });
      await api.syncAll();
      onConnected();
    } catch (err: any) {
      setError(err?.message || 'Failed to connect Intervals.icu account.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ maxWidth: 640, margin: '2.5rem auto', padding: '0 1rem' }}>
      <section className="card" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.4rem' }}>
          <Sparkles size={18} color="var(--accent-blaze)" />
          <span className="card-eyebrow">Welcome{displayName ? `, ${displayName}` : ''}</span>
        </div>
        <h1 className="serif" style={{ margin: '0 0 0.5rem', fontSize: '1.75rem', fontWeight: 400 }}>
          Connect Your Intervals.icu Account
        </h1>
        <p style={{ margin: '0 0 1.15rem', fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          Your account is approved and isolated in its own private database. Link your Intervals.icu Athlete ID and API key to sync your runs, wellness metrics, and 3D routes. Your API key is encrypted at rest on the server.
        </p>

        <div
          style={{
            padding: '0.8rem 0.95rem',
            borderRadius: 'var(--radius-md)',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
            marginBottom: '1.15rem',
            fontSize: '0.8rem',
            color: 'var(--text-secondary)',
            lineHeight: 1.55,
          }}
        >
          <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
            Where to find your credentials:
          </div>
          <div>
            1. Open{' '}
            <a
              href="https://intervals.icu/settings"
              target="_blank"
              rel="noreferrer"
              style={{ color: 'var(--accent-cobalt)', display: 'inline-flex', alignItems: 'center', gap: 3 }}
            >
              Intervals.icu Settings <ExternalLink size={11} />
            </a>
          </div>
          <div>2. Scroll to <strong>Developer Settings</strong> at the bottom.</div>
          <div>3. Copy your <strong>Athlete ID</strong> (e.g. <code>i123456</code>) and generate/copy your <strong>API Key</strong>.</div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div className="form-field">
            <label htmlFor="onboard-athlete-id">
              <KeyRound size={11} style={{ marginRight: 5, verticalAlign: 'middle' }} />
              Intervals.icu Athlete ID
            </label>
            <input
              id="onboard-athlete-id"
              type="text"
              value={athleteId}
              onChange={(e) => setAthleteId(e.target.value)}
              placeholder="i123456"
              required
              autoComplete="off"
            />
          </div>

          <div className="form-field">
            <label htmlFor="onboard-api-key">Intervals.icu API Key</label>
            <input
              id="onboard-api-key"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Paste your Intervals.icu API key"
              required
              autoComplete="off"
              data-1p-ignore="true"
              data-lpignore="true"
            />
          </div>

          {error && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.6rem 0.8rem',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--accent-crimson-soft)',
                border: '1px solid rgba(244,63,94,0.35)',
                fontSize: '0.8rem',
              }}
            >
              <AlertTriangle size={15} color="var(--accent-crimson)" style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '0.25rem' }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <RefreshCw size={14} className="spin" /> : null}
              {saving ? 'Connecting & Syncing…' : 'Connect & Sync Runs'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
