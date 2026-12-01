import { Calendar, ChevronDown, ChevronUp, Flame, Handshake, History, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { computeCareerStats } from '../lib/statsEngine';
import type { GameNightSession, Profile, Room } from '../types/spades';
import { AvatarBadge } from './AvatarBadge';
import { ScorecardModal } from './ScorecardModal';

interface StatsHubProps {
  rooms: Room[];
  profiles: Profile[];
  sessions: GameNightSession[];
}

export function StatsHub({ rooms, profiles, sessions }: StatsHubProps) {
  const [selectedSessionId, setSelectedSessionId] = useState<string>('all');
  const [subTab, setSubTab] = useState<'leaderboard' | 'history'>('leaderboard');
  const [expandedPlayerId, setExpandedPlayerId] = useState<string | null>(null);
  const [inspectRoom, setInspectRoom] = useState<Room | null>(null);

  const finishedRooms = useMemo(
    () =>
      rooms
        .filter((r) => r.status === 'finished' && r.winner)
        .filter((r) => (selectedSessionId === 'all' ? true : r.session_id === selectedSessionId)),
    [rooms, selectedSessionId]
  );

  const sessionsWithGames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rooms) {
      if (r.status === 'finished' && r.winner) {
        counts.set(r.session_id, (counts.get(r.session_id) ?? 0) + 1);
      }
    }
    return sessions
      .map((s) => ({ ...s, count: counts.get(s.id) ?? 0 }))
      .filter((s) => s.count > 0);
  }, [rooms, sessions]);

  const stats = useMemo(
    () =>
      computeCareerStats(
        rooms,
        profiles,
        selectedSessionId === 'all' ? undefined : selectedSessionId
      ),
    [rooms, profiles, selectedSessionId]
  );

  return (
    <div className="panel-card">
      <div className="stats-filter-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Trophy size={20} color="var(--gold-bright)" />
          <h2 style={{ fontSize: '1.12rem', color: 'var(--gold-bright)' }}>
            {selectedSessionId === 'all' ? 'All-Time Career Records' : 'Game Night Session'}
          </h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Calendar size={15} color="var(--text-muted)" />
          <select
            aria-label="Filter by Game Night Session"
            className="session-select"
            value={selectedSessionId}
            onChange={(e) => setSelectedSessionId(e.target.value)}
          >
            <option value="all">All-Time Career ({rooms.filter((r) => r.status === 'finished').length} games)</option>
            {sessionsWithGames.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} ({s.count} {s.count === 1 ? 'game' : 'games'})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="segmented-row" style={{ marginBottom: 16 }}>
        <button
          type="button"
          className={`seg-btn ${subTab === 'leaderboard' ? 'selected' : ''}`}
          onClick={() => setSubTab('leaderboard')}
        >
          <Trophy size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
          Leaderboard &amp; Stats
        </button>
        <button
          type="button"
          className={`seg-btn ${subTab === 'history' ? 'selected' : ''}`}
          onClick={() => setSubTab('history')}
        >
          <History size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />
          Game History ({finishedRooms.length})
        </button>
      </div>

      {subTab === 'leaderboard' ? (
        stats.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '36px 14px', color: 'var(--text-secondary)' }}>
            <div style={{ fontSize: '2.2rem', marginBottom: 8 }}>♠</div>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>No completed games yet</div>
            <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              Finish a table to unlock career win/loss records, Nil success rates, and partner chemistry.
            </div>
          </div>
        ) : (
          <div className="leaderboard-list">
            {stats.map((p, index) => {
              const isExpanded = expandedPlayerId === p.profileId;
              return (
                <div key={p.profileId} className={`leader-row ${index === 0 ? 'rank-1' : ''}`}>
                  <div className="leader-top">
                    <div className="leader-identity">
                      <span className="rank-num">#{index + 1}</span>
                      <AvatarBadge avatarId={p.avatar} size="sm" />
                      <div>
                        <div style={{ fontWeight: 800, fontSize: '0.96rem', display: 'flex', alignItems: 'center', gap: 6 }}>
                          {p.name}
                          {p.currentStreak >= 2 && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                fontSize: '0.7rem',
                                padding: '2px 7px',
                                borderRadius: 999,
                                background: 'var(--warning-bg)',
                                color: 'var(--warning)',
                              }}
                            >
                              <Flame size={11} /> {p.currentStreak}W Streak
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }} className="tabular">
                          {p.wins}W – {p.losses}L ({p.winRate}% Win Rate) · {p.gamesPlayed}{' '}
                          {p.gamesPlayed === 1 ? 'Game' : 'Games'}
                        </div>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right' }} className="tabular">
                      <div style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--gold-bright)' }}>
                        {p.winRate}%
                      </div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                        Avg Bid {p.avgBid}
                      </div>
                    </div>
                  </div>

                  <div className="stat-metrics-grid tabular">
                    <div className="stat-mini-box">
                      <div className="stat-mini-label">Nil Made</div>
                      <div className="stat-mini-val">
                        {p.nilAttempts > 0
                          ? `${p.nilMade}/${p.nilAttempts} (${Math.round((p.nilMade / p.nilAttempts) * 100)}%)`
                          : '—'}
                      </div>
                    </div>
                    <div className="stat-mini-box">
                      <div className="stat-mini-label">Blind Nil</div>
                      <div className="stat-mini-val">
                        {p.blindNilAttempts > 0
                          ? `${p.blindNilMade}/${p.blindNilAttempts}`
                          : '—'}
                      </div>
                    </div>
                    <div className="stat-mini-box">
                      <div className="stat-mini-label">Times Set</div>
                      <div className="stat-mini-val">{p.timesSet}</div>
                    </div>
                    <div className="stat-mini-box">
                      <div className="stat-mini-label">Bags / Pen.</div>
                      <div className="stat-mini-val">
                        {p.totalBags} <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>({p.bagPenalties}×)</span>
                      </div>
                    </div>
                  </div>

                  {p.bestPartner && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        paddingTop: 6,
                        borderTop: '1px solid rgba(255,255,255,0.06)',
                        fontSize: '0.8rem',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)' }}>
                        <Handshake size={14} color="var(--gold-main)" />
                        Best Partner: <strong style={{ color: 'var(--ivory)' }}>{p.bestPartner.partnerName}</strong>
                        <span className="tabular" style={{ color: 'var(--gold-bright)', fontWeight: 700 }}>
                          {p.bestPartner.wins}–{p.bestPartner.losses} ({p.bestPartner.winRate}%)
                        </span>
                      </div>

                      {p.partnerRecords.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-surface btn-sm"
                          onClick={() => setExpandedPlayerId(isExpanded ? null : p.profileId)}
                        >
                          All Partners {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>
                      )}
                    </div>
                  )}

                  {isExpanded && p.partnerRecords.length > 1 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 4 }}>
                      {p.partnerRecords.map((pr) => (
                        <div
                          key={pr.partnerId}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '6px 10px',
                            borderRadius: 8,
                            background: 'rgba(255,255,255,0.04)',
                            fontSize: '0.8rem',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <AvatarBadge avatarId={pr.partnerAvatar} size="xs" />
                            <span>{pr.partnerName}</span>
                          </div>
                          <span className="tabular" style={{ fontWeight: 700, color: 'var(--gold-bright)' }}>
                            {pr.wins}W – {pr.losses}L ({pr.winRate}%)
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : finishedRooms.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '32px 12px', color: 'var(--text-secondary)' }}>
          No finished games in this filter yet.
        </div>
      ) : (
        <div className="active-rooms-list">
          {finishedRooms.map((r) => {
            const sess = sessions.find((s) => s.id === r.session_id);
            const scoreLine =
              r.mode === 'partners'
                ? `${r.team_names.A}: ${r.winner?.finalScores.A ?? 0}  vs  ${r.team_names.B}: ${r.winner?.finalScores.B ?? 0}`
                : [0, 1, 2, 3]
                    .map((s) => `${r.seats[s]?.name ?? 'P'}: ${r.winner?.finalScores[String(s)] ?? 0}`)
                    .join(' · ');

            return (
              <button
                key={r.id}
                type="button"
                className="room-list-item"
                onClick={() => setInspectRoom(r)}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="room-code-chip">{r.code}</span>
                    <span style={{ fontWeight: 800, color: 'var(--gold-bright)', fontSize: '0.9rem' }}>
                      🏆 {r.winner?.label}
                    </span>
                    <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                      {r.rounds.length} rounds · {r.mode === 'partners' ? '2v2' : 'Cutthroat'}
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: '0.8rem',
                      color: 'var(--text-secondary)',
                      marginTop: 5,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    className="tabular"
                  >
                    {scoreLine}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginTop: 3 }}>
                    {sess?.title ?? 'Game Night'} · {new Date(r.updated_at).toLocaleString()}
                  </div>
                </div>
                <span className="btn btn-surface btn-sm">Scorecard</span>
              </button>
            );
          })}
        </div>
      )}

      {inspectRoom && <ScorecardModal room={inspectRoom} onClose={() => setInspectRoom(null)} />}
    </div>
  );
}
