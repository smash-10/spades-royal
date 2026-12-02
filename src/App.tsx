import {
  Cloud,
  KeyRound,
  Maximize2,
  Minimize2,
  PlusCircle,
  Swords,
  Trophy,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AvatarBadge } from './components/AvatarBadge';
import { CloudSetupModal } from './components/CloudSetupModal';
import { ProfileModal } from './components/ProfileModal';
import { StatsHub } from './components/StatsHub';
import { TableView } from './components/TableView';
import { useLandscapeFullscreen } from './lib/fullscreen';
import { isSoundMuted, playSoftTap, setSoundMuted } from './lib/sounds';
import { useScreenWakeLock } from './lib/wakeLock';
import { DEFAULT_RULES } from './lib/spadesEngine';
import {
  createRoom,
  getRoomByCode,
  getSavedProfileId,
  listProfiles,
  listRooms,
  listSessions,
  setSavedProfileId,
  subscribeToGlobal,
  subscribeToRoom,
} from './lib/store';
import { isSupabaseConfigured } from './lib/supabaseClient';
import type {
  FeltTheme,
  GameMode,
  GameNightSession,
  Profile,
  Room,
  RoomRules,
} from './types/spades';

const FELT_STORAGE_KEY = 'spades_royal_felt_theme';

function getInitialRoomCodeFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('room');
  return code ? code.trim().toUpperCase() : null;
}

function setRoomCodeInUrl(code: string | null) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (code) {
    url.searchParams.set('room', code);
  } else {
    url.searchParams.delete('room');
  }
  window.history.replaceState({}, '', url.toString());
}

export function App() {
  const [felt, setFelt] = useState<FeltTheme>(() => {
    try {
      const saved = localStorage.getItem(FELT_STORAGE_KEY) as FeltTheme | null;
      return saved === 'navy' || saved === 'crimson' ? saved : 'emerald';
    } catch {
      return 'emerald';
    }
  });
  const [muted, setMuted] = useState<boolean>(() => isSoundMuted());

  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [sessions, setSessions] = useState<GameNightSession[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [currentProfile, setCurrentProfile] = useState<Profile | null>(null);

  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(() =>
    getInitialRoomCodeFromUrl()
  );
  const [activeRoom, setActiveRoom] = useState<Room | null>(null);

  const [hubTab, setHubTab] = useState<'play' | 'stats'>('play');
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showCloudModal, setShowCloudModal] = useState(false);

  // Create table form state
  const [mode, setMode] = useState<GameMode>('partners');
  const [rules, setRules] = useState<RoomRules>({ ...DEFAULT_RULES });
  const [sessionChoice, setSessionChoice] = useState<string>('new');
  const [sessionTitle, setSessionTitle] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [hubError, setHubError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-felt', felt);
    try {
      localStorage.setItem(FELT_STORAGE_KEY, felt);
    } catch {
      // ignore
    }
  }, [felt]);

  const refreshAll = useCallback(async () => {
    try {
      const [pList, sList, rList] = await Promise.all([
        listProfiles(),
        listSessions(),
        listRooms(),
      ]);
      setProfiles(pList);
      setSessions(sList);
      setRooms(rList);

      const savedId = getSavedProfileId();
      if (savedId) {
        const found = pList.find((p) => p.id === savedId) ?? null;
        setCurrentProfile(found);
        if (!found) setShowProfileModal(true);
      } else {
        setShowProfileModal(true);
      }
    } catch (err) {
      setHubError(err instanceof Error ? err.message : 'Failed to load data.');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    // Pause global 150-room refetch while actively playing a table so every card play stays silky 60fps
    if (activeRoomCode) return;
    const unsub = subscribeToGlobal(() => {
      refreshAll();
    });
    return unsub;
  }, [activeRoomCode, refreshAll]);

  // Load & subscribe to the active room
  useEffect(() => {
    if (!activeRoomCode) {
      setActiveRoom(null);
      return;
    }

    let cancelled = false;
    getRoomByCode(activeRoomCode)
      .then((room) => {
        if (cancelled) return;
        if (!room) {
          setHubError(`Room "${activeRoomCode}" was not found.`);
          setActiveRoomCode(null);
          setRoomCodeInUrl(null);
        } else {
          setActiveRoom(room);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setHubError(err instanceof Error ? err.message : 'Could not join room.');
        }
      });

    const unsub = subscribeToRoom(activeRoomCode, (updated) => {
      setActiveRoom(updated);
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [activeRoomCode]);

  const handleOpenRoom = (code: string) => {
    const clean = code.trim().toUpperCase();
    setHubError(null);
    setActiveRoomCode(clean);
    setRoomCodeInUrl(clean);
  };

  const handleExitTable = () => {
    setActiveRoomCode(null);
    setActiveRoom(null);
    setRoomCodeInUrl(null);
    refreshAll();
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentProfile) {
      setShowProfileModal(true);
      return;
    }
    setHubError(null);
    setBusy(true);
    try {
      const room = await createRoom({
        hostProfile: currentProfile,
        mode,
        rules,
        sessionId: sessionChoice === 'new' ? undefined : sessionChoice,
        sessionTitle: sessionChoice === 'new' ? sessionTitle : undefined,
      });
      playSoftTap();
      handleOpenRoom(room.code);
    } catch (err) {
      setHubError(err instanceof Error ? err.message : 'Failed to create room.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = joinCode.trim().toUpperCase();
    if (clean.length < 4) {
      setHubError('Enter a 4-character room code.');
      return;
    }
    setHubError(null);
    setBusy(true);
    try {
      const found = await getRoomByCode(clean);
      if (!found) {
        setHubError(`No table found with code "${clean}". Double-check the code or scan the host's QR.`);
      } else {
        playSoftTap();
        setJoinCode('');
        handleOpenRoom(found.code);
      }
    } catch (err) {
      setHubError(err instanceof Error ? err.message : 'Could not join room.');
    } finally {
      setBusy(false);
    }
  };

  const liveRooms = useMemo(
    () => rooms.filter((r) => r.status !== 'finished').slice(0, 8),
    [rooms]
  );

  const { isFullscreen, fullscreenSupported, toggleFullscreen } = useLandscapeFullscreen();
  useScreenWakeLock(Boolean(activeRoom));

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setSoundMuted(next);
  };

  const handleSelectProfile = (prof: Profile) => {
    setCurrentProfile(prof);
    setSavedProfileId(prof.id);
    setShowProfileModal(false);
  };

  const handleSwitchLocalProfile = (profileId: string) => {
    const found = profiles.find((p) => p.id === profileId);
    if (found) {
      setCurrentProfile(found);
      setSavedProfileId(found.id);
    }
  };

  return (
    <div
      className={`app-shell ${activeRoom && currentProfile ? 'in-table' : ''} ${isFullscreen ? 'is-fullscreen' : ''}`}
    >
      {/* Persistent Casino Top Bar */}
      <header className="top-nav">
        <button
          type="button"
          className="brand-mark"
          onClick={activeRoom ? handleExitTable : () => setHubTab('play')}
        >
          <span className="brand-spade" aria-hidden="true">
            ♠
          </span>
          <div>
            <div className="brand-title">SPADES ROYAL</div>
            <div className="brand-sub">Live Table Portal</div>
          </div>
        </button>

        <div className="nav-actions">
          <div className="theme-swatches" role="group" aria-label="Felt table theme">
            <button
              type="button"
              className={`theme-swatch ${felt === 'emerald' ? 'active' : ''}`}
              style={{ background: '#136141' }}
              title="Classic Emerald Felt"
              aria-label="Classic Emerald Felt"
              onClick={() => setFelt('emerald')}
            />
            <button
              type="button"
              className={`theme-swatch ${felt === 'navy' ? 'active' : ''}`}
              style={{ background: '#154070' }}
              title="Royal Navy Felt"
              aria-label="Royal Navy Felt"
              onClick={() => setFelt('navy')}
            />
            <button
              type="button"
              className={`theme-swatch ${felt === 'crimson' ? 'active' : ''}`}
              style={{ background: '#751c2f' }}
              title="Velvet Crimson Felt"
              aria-label="Velvet Crimson Felt"
              onClick={() => setFelt('crimson')}
            />
          </div>

          {fullscreenSupported && (
            <button
              type="button"
              className="icon-btn"
              onClick={toggleFullscreen}
              title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            >
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          )}

          <button
            type="button"
            className="icon-btn"
            onClick={toggleMute}
            title={muted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
            aria-label={muted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() => setShowCloudModal(true)}
            title="Cloud Sync Status & Free Deploy Guide"
            aria-label="Cloud Sync Status"
          >
            <Cloud
              size={16}
              color={isSupabaseConfigured ? 'var(--success)' : 'var(--warning)'}
            />
          </button>

          {currentProfile && (
            <button
              type="button"
              className="profile-pill"
              onClick={() => setShowProfileModal(true)}
            >
              <AvatarBadge avatarId={currentProfile.avatar} size="xs" />
              <span>{currentProfile.name}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Route: Live Table OR Home Hub */}
      {activeRoom && currentProfile ? (
        <TableView
          room={activeRoom}
          allRooms={rooms}
          profiles={profiles}
          currentProfile={currentProfile}
          muted={muted}
          onToggleMute={toggleMute}
          isFullscreen={isFullscreen}
          fullscreenSupported={fullscreenSupported}
          onToggleFullscreen={toggleFullscreen}
          onOptimisticRoom={setActiveRoom}
          onExitTable={handleExitTable}
          onOpenRoomCode={handleOpenRoom}
          onSwitchLocalProfile={!isSupabaseConfigured ? handleSwitchLocalProfile : undefined}
        />
      ) : (
        <main className="hub-container">
          <section className="vip-hero-banner">
            <img
              src="/assets/royal_hand_hero.jpg"
              alt="Royal Spades hand and gold poker chips on casino felt"
              className="vip-hero-bg"
            />
            <div className="vip-hero-scrim" />
            <div className="vip-hero-content">
              <div className="vip-hero-kicker">♠ LIVE IN-PERSON CARD TABLE ♠</div>
              <h1>Spades Royal</h1>
              <p>
                Real cards in your hands, live bids and scores on every phone. Deal a table in seconds and bring everyone in with a QR scan.
              </p>
              <div className="vip-hero-stats tabular">
                <div className="vip-stat-chip">
                  <strong>{liveRooms.length}</strong>
                  <span>Live Tables</span>
                </div>
                <div className="vip-stat-chip">
                  <strong>{rooms.filter((r) => r.status === 'finished').length}</strong>
                  <span>Games Logged</span>
                </div>
                <div className="vip-stat-chip">
                  <strong>{profiles.length}</strong>
                  <span>Club Players</span>
                </div>
              </div>
            </div>
          </section>

          {/* Sync Status Strip */}
          <div className="sync-banner">
            <div>
              <span className={`sync-dot ${isSupabaseConfigured ? 'cloud' : 'local'}`} />
              {isSupabaseConfigured ? (
                <span>
                  <strong>Cloud Realtime Active</strong> — Phones sync live via Supabase
                </span>
              ) : (
                <span>
                  <strong>Local Live Sync Preview</strong> — Syncs across tabs right now. Add free Supabase keys anytime for cross-phone play.
                </span>
              )}
            </div>
            <button
              type="button"
              className="btn btn-surface btn-sm"
              onClick={() => setShowCloudModal(true)}
            >
              {isSupabaseConfigured ? 'Cloud Info' : 'Go Live Free'}
            </button>
          </div>

          {/* Main Hub Tabs */}
          <div className="hub-tabs" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <button
              type="button"
              className={`hub-tab ${hubTab === 'play' ? 'active' : ''}`}
              onClick={() => setHubTab('play')}
            >
              <PlusCircle size={16} /> Host &amp; Join Table
            </button>
            <button
              type="button"
              className={`hub-tab ${hubTab === 'stats' ? 'active' : ''}`}
              onClick={() => setHubTab('stats')}
            >
              <Trophy size={16} /> Career Records &amp; Sessions
            </button>
          </div>

          {hubError && <div className="error-alert">{hubError}</div>}

          {hubTab === 'play' ? (
            <div className="hub-grid">
              {/* Host New Table Panel */}
              <form className="panel-card" onSubmit={handleCreateRoom}>
                <div className="panel-header">
                  <h2>Start a New Table</h2>
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    You&apos;ll get a QR + 4-letter code
                  </span>
                </div>

                <span className="field-label">Table Style</span>
                <div className="mode-toggle-grid">
                  <button
                    type="button"
                    className={`mode-option ${(rules.tableType ?? 'physical') === 'physical' ? 'selected' : ''}`}
                    onClick={() => setRules((r) => ({ ...r, tableType: 'physical' }))}
                  >
                    <div className="mode-option-title">
                      <span style={{ color: 'var(--gold-bright)' }}>🂡</span> Live Physical Cards
                    </div>
                    <div className="mode-option-desc">Real deck at your table · live bids &amp; scoring</div>
                  </button>
                  <button
                    type="button"
                    className={`mode-option ${rules.tableType === 'virtual' ? 'selected' : ''}`}
                    onClick={() => setRules((r) => ({ ...r, tableType: 'virtual' }))}
                  >
                    <div className="mode-option-title">
                      <span style={{ color: 'var(--gold-bright)' }}>♠</span> Virtual Deck (Play!)
                    </div>
                    <div className="mode-option-desc">Deal 13 cards to each phone · optional AI bots</div>
                  </button>
                </div>

                <span className="field-label">Game Mode</span>
                <div className="mode-toggle-grid">
                  <button
                    type="button"
                    className={`mode-option ${mode === 'partners' ? 'selected' : ''}`}
                    onClick={() => setMode('partners')}
                  >
                    <div className="mode-option-title">
                      <Users size={15} color="var(--gold-bright)" /> 2v2 Partnerships
                    </div>
                    <div className="mode-option-desc">Classic across-the-table teams</div>
                  </button>
                  <button
                    type="button"
                    className={`mode-option ${mode === 'cutthroat' ? 'selected' : ''}`}
                    onClick={() => setMode('cutthroat')}
                  >
                    <div className="mode-option-title">
                      <Swords size={15} color="var(--gold-bright)" /> Cutthroat Solo
                    </div>
                    <div className="mode-option-desc">4 players, every hand for yourself</div>
                  </button>
                </div>

                <div style={{ marginBottom: 14 }}>
                  <span className="field-label">Target Score</span>
                  <div className="segmented-row tabular">
                    {([250, 300, 500] as const).map((pts) => (
                      <button
                        key={pts}
                        type="button"
                        className={`seg-btn ${rules.targetScore === pts ? 'selected' : ''}`}
                        onClick={() => setRules((r) => ({ ...r, targetScore: pts }))}
                      >
                        {pts} pts
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rules-toggles">
                  <div className="rule-toggle-row">
                    <div>
                      <div className="rule-toggle-title">Sandbag Penalty (-100 per 10 bags)</div>
                      <div className="rule-toggle-sub">Overtricks accumulate and penalize at 10</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rules.bagPenaltyThreshold > 0}
                      className={`switch ${rules.bagPenaltyThreshold > 0 ? 'on' : ''}`}
                      onClick={() =>
                        setRules((r) => ({
                          ...r,
                          bagPenaltyThreshold: r.bagPenaltyThreshold > 0 ? 0 : 10,
                        }))
                      }
                    />
                  </div>

                  <div className="rule-toggle-row">
                    <div>
                      <div className="rule-toggle-title">Allow Blind Nil (±200 pts)</div>
                      <div className="rule-toggle-sub">Bid zero before looking at your hand</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rules.allowBlindNil}
                      className={`switch ${rules.allowBlindNil ? 'on' : ''}`}
                      onClick={() =>
                        setRules((r) => ({ ...r, allowBlindNil: !r.allowBlindNil }))
                      }
                    />
                  </div>

                  {rules.allowBlindNil && (
                    <div className="rule-toggle-row">
                      <div>
                        <div className="rule-toggle-title">Blind Nil Only When Down 100+</div>
                        <div className="rule-toggle-sub">Classic house rule for trailing teams</div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rules.blindNilOnlyWhenDown}
                        className={`switch ${rules.blindNilOnlyWhenDown ? 'on' : ''}`}
                        onClick={() =>
                          setRules((r) => ({
                            ...r,
                            blindNilOnlyWhenDown: !r.blindNilOnlyWhenDown,
                          }))
                        }
                      />
                    </div>
                  )}

                  <div className="rule-toggle-row">
                    <div>
                      <div className="rule-toggle-title">10-for-200 Bonus</div>
                      <div className="rule-toggle-sub">Bidding 10+ tricks awards 200 instead of 100</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={rules.tenForTwoHundred}
                      className={`switch ${rules.tenForTwoHundred ? 'on' : ''}`}
                      onClick={() =>
                        setRules((r) => ({
                          ...r,
                          tenForTwoHundred: !r.tenForTwoHundred,
                        }))
                      }
                    />
                  </div>

                  {mode === 'partners' && (
                    <div className="rule-toggle-row">
                      <div>
                        <div className="rule-toggle-title">Minimum Team Bid of 4</div>
                        <div className="rule-toggle-sub">Require combined non-nil partner bid ≥ 4</div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rules.minTeamBid >= 4}
                        className={`switch ${rules.minTeamBid >= 4 ? 'on' : ''}`}
                        onClick={() =>
                          setRules((r) => ({
                            ...r,
                            minTeamBid: r.minTeamBid >= 4 ? 0 : 4,
                          }))
                        }
                      />
                    </div>
                  )}
                </div>

                {/* Game Night Session Selector */}
                <div style={{ marginBottom: 16 }}>
                  <label className="field-label" htmlFor="session-choice-select">
                    Game Night Session
                  </label>
                  <select
                    id="session-choice-select"
                    className="session-select"
                    style={{ width: '100%', marginBottom: sessionChoice === 'new' ? 8 : 0 }}
                    value={sessionChoice}
                    onChange={(e) => setSessionChoice(e.target.value)}
                  >
                    <option value="new">+ Start New Game Night Session</option>
                    {sessions.slice(0, 10).map((s) => (
                      <option key={s.id} value={s.id}>
                        Add to: {s.title}
                      </option>
                    ))}
                  </select>
                  {sessionChoice === 'new' && (
                    <input
                      type="text"
                      className="text-input"
                      placeholder="Optional session title (e.g., Friday Spades Night)"
                      value={sessionTitle}
                      onChange={(e) => setSessionTitle(e.target.value)}
                    />
                  )}
                </div>

                <button
                  id="create-table-btn"
                  type="submit"
                  className="btn btn-gold btn-lg btn-full"
                  disabled={busy}
                >
                  <PlusCircle size={18} /> Create Live Table
                </button>
              </form>

              {/* Right Column: Join Room & Active Tables */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <form className="panel-card" onSubmit={handleJoinByCode}>
                  <div className="panel-header">
                    <h2>Join with Room Code</h2>
                    <KeyRound size={18} color="var(--gold-main)" />
                  </div>
                  <p style={{ margin: '0 0 12px', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                    Enter the 4-character code shown on your friend&apos;s phone (or simply scan their QR code).
                  </p>
                  <input
                    id="join-room-code-input"
                    type="text"
                    maxLength={4}
                    className="text-input code-input"
                    placeholder="ABCD"
                    value={joinCode}
                    onChange={(e) =>
                      setJoinCode(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4))
                    }
                  />
                  <button
                    id="join-table-btn"
                    type="submit"
                    className="btn btn-ivory btn-lg btn-full"
                    style={{ marginTop: 12 }}
                    disabled={busy || joinCode.length < 4}
                  >
                    Join Table
                  </button>
                </form>

                <div className="panel-card">
                  <div className="panel-header" style={{ marginBottom: 8 }}>
                    <h2>Live Tables</h2>
                    <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      {liveRooms.length} active
                    </span>
                  </div>

                  {liveRooms.length === 0 ? (
                    <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', padding: '12px 0' }}>
                      No active tables right now. Start a new one to deal the first hand!
                    </div>
                  ) : (
                    <div className="active-rooms-list">
                      {liveRooms.map((r) => {
                        const seated = r.seats.filter(Boolean).length;
                        return (
                          <button
                            key={r.id}
                            type="button"
                            className="room-list-item"
                            onClick={() => handleOpenRoom(r.code)}
                          >
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span className="room-code-chip">{r.code}</span>
                                <span style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                                  {r.rules.tableType === 'virtual' ? '♠ Virtual · ' : ''}
                                  {r.mode === 'partners' ? '2v2' : 'Cutthroat'} · {r.rules.targetScore}
                                </span>
                              </div>
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                                {r.status === 'lobby'
                                  ? `Lobby (${seated}/4 seated)`
                                  : `Round ${r.current_round} · ${r.status}`}
                              </div>
                            </div>
                            <span className="btn btn-surface btn-sm">Open</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <StatsHub rooms={rooms} profiles={profiles} sessions={sessions} />
          )}
        </main>
      )}

      {loaded && showProfileModal && (
        <ProfileModal
          profiles={profiles}
          currentProfile={currentProfile}
          canClose={Boolean(currentProfile)}
          onSelectProfile={handleSelectProfile}
          onProfilesChanged={refreshAll}
          onClose={() => setShowProfileModal(false)}
        />
      )}

      {showCloudModal && <CloudSetupModal onClose={() => setShowCloudModal(false)} />}
    </div>
  );
}

export default App;
