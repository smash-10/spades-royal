import { Lock, Plus, ShieldCheck, Sparkles, UserCheck, X } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { AVATARS } from '../lib/avatars';
import { playSoftTap } from '../lib/sounds';
import { createProfile, updateProfileAvatar, verifyProfilePin } from '../lib/store';
import type { Profile } from '../types/spades';
import { AvatarBadge } from './AvatarBadge';

interface ProfileModalProps {
  profiles: Profile[];
  currentProfile: Profile | null;
  canClose: boolean;
  onSelectProfile: (profile: Profile) => void;
  onProfilesChanged: () => void;
  onClose: () => void;
}

export function ProfileModal({
  profiles,
  currentProfile,
  canClose,
  onSelectProfile,
  onProfilesChanged,
  onClose,
}: ProfileModalProps) {
  const [tab, setTab] = useState<'pick' | 'create' | 'avatar'>(
    profiles.length > 0 ? 'pick' : 'create'
  );
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(currentProfile?.avatar ?? AVATARS[0].id);
  const [pin, setPin] = useState('');
  const [pinPromptProfile, setPinPromptProfile] = useState<Profile | null>(null);
  const [enteredPin, setEnteredPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handlePick = async (profile: Profile) => {
    setError(null);
    playSoftTap();
    if (profile.pin_hash) {
      setPinPromptProfile(profile);
      setEnteredPin('');
      return;
    }
    onSelectProfile(profile);
  };

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinPromptProfile) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await verifyProfilePin(pinPromptProfile, enteredPin);
      if (!ok) {
        setError('Wrong PIN. Try again.');
      } else {
        onSelectProfile(pinPromptProfile);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (pin && !/^\d{4}$/.test(pin)) {
      setError('PIN must be 4 digits.');
      return;
    }
    setBusy(true);
    try {
      const created = await createProfile(name, avatar, pin || undefined);
      playSoftTap();
      onProfilesChanged();
      onSelectProfile(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAvatar = async (newAvatarId: string) => {
    if (!currentProfile) return;
    setError(null);
    setBusy(true);
    try {
      const updated = await updateProfileAvatar(currentProfile.id, newAvatarId);
      playSoftTap();
      onProfilesChanged();
      onSelectProfile(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update avatar.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div className="modal-backdrop" onClick={canClose ? onClose : undefined}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{pinPromptProfile ? `Unlock ${pinPromptProfile.name}` : "Who's Playing?"}</h2>
          {canClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          )}
        </div>

        {error && <div className="error-alert">{error}</div>}

        {pinPromptProfile ? (
          <form onSubmit={handleVerifyPin}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, marginBottom: 18 }}>
              <AvatarBadge avatarId={pinPromptProfile.avatar} size="lg" />
              <div style={{ fontWeight: 800, fontSize: '1.08rem' }}>{pinPromptProfile.name}</div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                Enter your 4-digit PIN
              </div>
            </div>

            <input
              id="profile-pin-verify"
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoFocus
              className="text-input code-input"
              placeholder="••••"
              value={enteredPin}
              onChange={(e) => setEnteredPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            />

            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button
                type="button"
                className="btn btn-surface btn-full"
                onClick={() => {
                  setPinPromptProfile(null);
                  setError(null);
                }}
              >
                Back
              </button>
              <button
                type="submit"
                className="btn btn-gold btn-full"
                disabled={busy || enteredPin.length !== 4}
              >
                <ShieldCheck size={17} /> Unlock
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="segmented-row" style={{ marginBottom: 14 }}>
              <button
                type="button"
                className={`seg-btn ${tab === 'pick' ? 'selected' : ''}`}
                onClick={() => {
                  setTab('pick');
                  setError(null);
                }}
              >
                <UserCheck size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                Players
              </button>
              {currentProfile && (
                <button
                  type="button"
                  className={`seg-btn ${tab === 'avatar' ? 'selected' : ''}`}
                  onClick={() => {
                    setAvatar(currentProfile.avatar);
                    setTab('avatar');
                    setError(null);
                  }}
                >
                  <Sparkles size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                  My Avatar
                </button>
              )}
              <button
                type="button"
                className={`seg-btn ${tab === 'create' ? 'selected' : ''}`}
                onClick={() => {
                  setTab('create');
                  setError(null);
                }}
              >
                <Plus size={14} style={{ verticalAlign: '-2px', marginRight: 5 }} />
                New
              </button>
            </div>

            {tab === 'pick' ? (
              profiles.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '18px 8px', color: 'var(--text-secondary)' }}>
                  <p style={{ margin: '0 0 14px' }}>No players yet—jump in and make a profile!</p>
                  <button className="btn btn-gold" onClick={() => setTab('create')}>
                    <Plus size={16} /> Create Profile
                  </button>
                </div>
              ) : (
                <div className="profile-roster-grid">
                  {profiles.map((p) => {
                    const isCurrent = currentProfile?.id === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        className="roster-card"
                        style={
                          isCurrent
                            ? { borderColor: 'var(--gold-bright)', background: 'rgba(216,175,75,0.16)' }
                            : undefined
                        }
                        onClick={() => handlePick(p)}
                      >
                        <AvatarBadge avatarId={p.avatar} size="md" />
                        <div style={{ fontWeight: 700, fontSize: '0.92rem', display: 'flex', alignItems: 'center', gap: 4 }}>
                          {p.name}
                          {p.pin_hash && <Lock size={12} color="var(--gold-main)" />}
                        </div>
                        {isCurrent && (
                          <span style={{ fontSize: '0.7rem', color: 'var(--gold-bright)', fontWeight: 800 }}>
                            Playing as you
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )
            ) : tab === 'avatar' && currentProfile ? (
              <div>
                <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginBottom: 12 }}>
                  Tap any icon to update <strong style={{ color: 'var(--ivory)' }}>{currentProfile.name}</strong>&apos;s look:
                </div>
                <div className="avatar-picker-grid">
                  {AVATARS.map((av) => (
                    <button
                      key={av.id}
                      type="button"
                      disabled={busy}
                      className={`avatar-pick-btn ${currentProfile.avatar === av.id ? 'selected' : ''}`}
                      onClick={() => handleSaveAvatar(av.id)}
                    >
                      <AvatarBadge avatarId={av.id} size="sm" />
                      <span>{av.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <form onSubmit={handleCreate}>
                <div style={{ marginBottom: 14 }}>
                  <label className="field-label" htmlFor="new-profile-name">
                    Name
                  </label>
                  <input
                    id="new-profile-name"
                    type="text"
                    className="text-input"
                    placeholder="e.g., Jordan"
                    maxLength={20}
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>

                <div style={{ marginBottom: 14 }}>
                  <span className="field-label">Pick Your Avatar</span>
                  <div className="avatar-picker-grid">
                    {AVATARS.map((av) => (
                      <button
                        key={av.id}
                        type="button"
                        className={`avatar-pick-btn ${avatar === av.id ? 'selected' : ''}`}
                        onClick={() => setAvatar(av.id)}
                      >
                        <AvatarBadge avatarId={av.id} size="sm" />
                        <span>{av.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ marginBottom: 16 }}>
                  <label className="field-label" htmlFor="new-profile-pin">
                    4-Digit PIN (Optional)
                  </label>
                  <input
                    id="new-profile-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    className="text-input"
                    placeholder="Leave blank for 1-tap login"
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  />
                </div>

                <button
                  id="create-profile-submit"
                  type="submit"
                  className="btn btn-gold btn-lg btn-full"
                  disabled={busy || !name.trim()}
                >
                  Let&apos;s Play as {name.trim() || '...'}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
