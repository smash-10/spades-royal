import { Check, Copy, Share2, X } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { isSupabaseConfigured } from '../lib/supabaseClient';

interface QrInviteModalProps {
  roomCode: string;
  onClose: () => void;
}

export function QrInviteModal({ roomCode, onClose }: QrInviteModalProps) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?room=${roomCode}`
      : `?room=${roomCode}`;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(inviteUrl, {
      width: 220,
      margin: 1,
      color: { dark: '#0b2419', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (active) setQrUrl(dataUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [inviteUrl]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Join my Spades Table (${roomCode})`,
          text: `Tap to join our live Spades table — Room Code: ${roomCode}`,
          url: inviteUrl,
        });
      } catch {
        // canceled
      }
    } else {
      handleCopy();
    }
  };

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Invite Friends</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <p style={{ margin: '0 0 14px', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
          Scan with any phone camera, or enter the code:
        </p>

        {qrUrl && (
          <div className="qr-box">
            <img src={qrUrl} alt={`QR Code for room ${roomCode}`} width={200} height={200} />
          </div>
        )}

        <div className="qr-code-big">{roomCode}</div>
        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', wordBreak: 'break-all', marginBottom: 16 }}>
          {inviteUrl}
        </div>

        {!isSupabaseConfigured && (
          <div
            style={{
              fontSize: '0.78rem',
              color: 'var(--warning)',
              background: 'var(--warning-bg)',
              padding: '9px 12px',
              borderRadius: 10,
              marginBottom: 14,
              textAlign: 'left',
            }}
          >
            <strong>Local Live Sync Mode:</strong> Open this invite link in another tab on this browser to test live multi-phone sync. Connect your free Supabase project to sync across separate phones!
          </div>
        )}

        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn btn-surface btn-full" onClick={handleCopy}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            {copied ? 'Link Copied!' : 'Copy Link'}
          </button>
          <button type="button" className="btn btn-gold btn-full" onClick={handleShare}>
            <Share2 size={16} /> Share Invite
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
