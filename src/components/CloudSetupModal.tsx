import { Check, Cloud, Copy, X } from 'lucide-react';
import { useState } from 'react';
import { isSupabaseConfigured } from '../lib/supabaseClient';

interface CloudSetupModalProps {
  onClose: () => void;
}

const ENV_SNIPPET = `VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key`;

export function CloudSetupModal({ onClose }: CloudSetupModalProps) {
  const [copied, setCopied] = useState(false);

  const copyEnv = async () => {
    try {
      await navigator.clipboard.writeText(ENV_SNIPPET);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Cloud size={20} /> Free Cloud Hosting (Vercel + Supabase)
          </h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
          <p style={{ marginTop: 0 }}>
            <strong>Current Mode:</strong>{' '}
            {isSupabaseConfigured ? (
              <span style={{ color: 'var(--success)', fontWeight: 700 }}>
                Connected to Supabase Cloud Realtime (all phones sync live!)
              </span>
            ) : (
              <span style={{ color: 'var(--warning)', fontWeight: 700 }}>
                Local Live Sync Preview (syncs live across tabs in this browser; zero setup required)
              </span>
            )}
          </p>

          <p>To host this for free so any friend can start a game on their phone and invite others by QR code:</p>

          <ol style={{ paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <li>
              <strong>Create a free Supabase project</strong> at <code>supabase.com</code> (free tier never sleeps during active play and holds thousands of games).
            </li>
            <li>
              Open <strong>SQL Editor</strong> in Supabase, paste the contents of <code>supabase/schema.sql</code> from this project, and click <strong>Run</strong>.
            </li>
            <li>
              In Supabase go to <strong>Project Settings → API</strong> and copy your <code>Project URL</code> and <code>anon public</code> key into your <code>.env</code> file (or Vercel Environment Variables):
              <div
                style={{
                  marginTop: 8,
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'rgba(0,0,0,0.42)',
                  border: '1px solid var(--border-subtle)',
                  fontFamily: 'monospace',
                  fontSize: '0.78rem',
                  color: 'var(--gold-bright)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <pre style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{ENV_SNIPPET}</pre>
                <button className="btn btn-surface btn-sm" onClick={copyEnv}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </li>
            <li>
              <strong>Deploy free to Vercel or Netlify</strong> by connecting your GitHub repo and adding those two environment variables. Done!
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}
