import { Flag, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { formatBidLabel, getLatestBags, getLatestScores, SEAT_LABELS } from '../lib/spadesEngine';
import { roomHasBot } from '../lib/statsEngine';
import type { Room, SeatIndex } from '../types/spades';
import { AvatarBadge } from './AvatarBadge';

interface ScorecardModalProps {
  room: Room;
  canEndEarly?: boolean;
  onRequestEndEarly?: () => void;
  onClose: () => void;
}

export function ScorecardModal({
  room,
  canEndEarly,
  onRequestEndEarly,
  onClose,
}: ScorecardModalProps) {
  const isPartners = room.mode === 'partners';
  const latestScores = getLatestScores(room.mode, room.rounds);
  const latestBags = getLatestBags(room.mode, room.rounds);
  const hasBot = roomHasBot(room);

  const teamAPlayers = [room.seats[0], room.seats[2]].filter(Boolean);
  const teamBPlayers = [room.seats[1], room.seats[3]].filter(Boolean);

  const modalContent = (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Table Scorecard — Room {room.code}</h2>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
              {isPartners ? '2v2 Partnerships' : '4-Player Cutthroat'} · Target {room.rules.targetScore} pts ·{' '}
              {room.rules.bagPenaltyThreshold > 0
                ? `${room.rules.bagPenaltyThreshold} Bags = ${room.rules.bagPenaltyPoints}`
                : 'No Bag Penalty'}
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {/* Clear Team Roster Summary Banner */}
        {isPartners && (
          <div className="sc-teams-banner tabular">
            <div className="sc-team-card team-a">
              <div className="sc-team-card-top">
                <span className="sc-team-label">
                  <span className="team-gem gold" /> Team A (N/S)
                </span>
                <span className="sc-team-score">{latestScores.A ?? 0}</span>
              </div>
              <div className="sc-team-roster">
                {teamAPlayers.map((p) => (
                  <span key={p!.profileId} className="sc-player-chip">
                    <AvatarBadge avatarId={p!.avatar} size="xs" />
                    <span>{p!.name}</span>
                  </span>
                ))}
              </div>
              <div className="sc-team-bags">
                💰 {latestBags.A ?? 0}
                {room.rules.bagPenaltyThreshold > 0 ? ` / ${room.rules.bagPenaltyThreshold}` : ''} bags
              </div>
            </div>

            <div className="sc-team-card team-b">
              <div className="sc-team-card-top">
                <span className="sc-team-label">
                  <span className="team-gem ivory" /> Team B (E/W)
                </span>
                <span className="sc-team-score">{latestScores.B ?? 0}</span>
              </div>
              <div className="sc-team-roster">
                {teamBPlayers.map((p) => (
                  <span key={p!.profileId} className="sc-player-chip">
                    <AvatarBadge avatarId={p!.avatar} size="xs" />
                    <span>{p!.name}</span>
                  </span>
                ))}
              </div>
              <div className="sc-team-bags">
                💰 {latestBags.B ?? 0}
                {room.rules.bagPenaltyThreshold > 0 ? ` / ${room.rules.bagPenaltyThreshold}` : ''} bags
              </div>
            </div>
          </div>
        )}

        {room.rounds.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '26px 12px', color: 'var(--text-secondary)' }}>
            No completed rounds yet. Scores will appear here hand by hand!
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="scorecard-table tabular">
              <thead>
                <tr>
                  <th>Rd</th>
                  {isPartners ? (
                    <>
                      <th className="sc-col-a">{room.team_names.A}</th>
                      <th className="sc-col-a">Total</th>
                      <th className="sc-col-b">{room.team_names.B}</th>
                      <th className="sc-col-b">Total</th>
                    </>
                  ) : (
                    [0, 1, 2, 3].map((s) => (
                      <th key={s}>{room.seats[s]?.name ?? SEAT_LABELS[s as SeatIndex]}</th>
                    ))
                  )}
                </tr>
              </thead>
              <tbody>
                {room.rounds.map((r) => (
                  <tr key={r.roundNumber}>
                    <td style={{ fontWeight: 800, color: 'var(--gold-main)' }}>#{r.roundNumber}</td>
                    {isPartners ? (
                      <>
                        <td>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                            Bid {r.breakdown.A?.bidSummary} · Won {r.breakdown.A?.tricksWon}
                          </div>
                          <span className={(r.scoreDeltas.A ?? 0) >= 0 ? 'delta-pos' : 'delta-neg'}>
                            {(r.scoreDeltas.A ?? 0) >= 0 ? '+' : ''}
                            {r.scoreDeltas.A}
                          </span>
                          {(r.bagsDeltas.A ?? 0) > 0 && (
                            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginLeft: 6 }}>
                              (+{r.bagsDeltas.A}b)
                            </span>
                          )}
                        </td>
                        <td style={{ fontWeight: 800, fontSize: '0.96rem' }}>
                          {r.cumulativeScores.A}
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                            {r.cumulativeBags.A} bags
                          </div>
                        </td>
                        <td>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                            Bid {r.breakdown.B?.bidSummary} · Won {r.breakdown.B?.tricksWon}
                          </div>
                          <span className={(r.scoreDeltas.B ?? 0) >= 0 ? 'delta-pos' : 'delta-neg'}>
                            {(r.scoreDeltas.B ?? 0) >= 0 ? '+' : ''}
                            {r.scoreDeltas.B}
                          </span>
                          {(r.bagsDeltas.B ?? 0) > 0 && (
                            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginLeft: 6 }}>
                              (+{r.bagsDeltas.B}b)
                            </span>
                          )}
                        </td>
                        <td style={{ fontWeight: 800, fontSize: '0.96rem' }}>
                          {r.cumulativeScores.B}
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                            {r.cumulativeBags.B} bags
                          </div>
                        </td>
                      </>
                    ) : (
                      [0, 1, 2, 3].map((s) => {
                        const k = String(s);
                        const delta = r.scoreDeltas[k] ?? 0;
                        return (
                          <td key={s}>
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                              {formatBidLabel(r.bids[s])} / {r.tricks[s] ?? 0}
                            </div>
                            <span className={delta >= 0 ? 'delta-pos' : 'delta-neg'}>
                              {delta >= 0 ? '+' : ''}
                              {delta}
                            </span>
                            <div style={{ fontWeight: 800 }}>{r.cumulativeScores[k]}</div>
                          </td>
                        );
                      })
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {canEndEarly && onRequestEndEarly && (
          <div
            style={{
              marginTop: 18,
              paddingTop: 14,
              borderTop: '1px solid rgba(255,255,255,0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              {hasBot
                ? 'Wrapping up early? Finalize with current scores (bot games don\u2019t count on stats).'
                : 'Wrapping up early? Finalize with current scores & count on stats.'}
            </span>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                onClose();
                onRequestEndEarly();
              }}
            >
              <Flag size={14} /> End Game Early
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
}
