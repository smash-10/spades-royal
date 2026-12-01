import { X } from 'lucide-react';
import { formatBidLabel, SEAT_LABELS } from '../lib/spadesEngine';
import type { Room, SeatIndex } from '../types/spades';

interface ScorecardModalProps {
  room: Room;
  onClose: () => void;
}

export function ScorecardModal({ room, onClose }: ScorecardModalProps) {
  const isPartners = room.mode === 'partners';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Table Scorecard — Room {room.code}</h2>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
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

        {room.rounds.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '32px 12px', color: 'var(--text-secondary)' }}>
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
                      <th>{room.team_names.A}</th>
                      <th>Total</th>
                      <th>{room.team_names.B}</th>
                      <th>Total</th>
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
                          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                            Bid {r.breakdown.A?.bidSummary} · Won {r.breakdown.A?.tricksWon}
                          </div>
                          <span
                            className={
                              (r.scoreDeltas.A ?? 0) >= 0 ? 'delta-pos' : 'delta-neg'
                            }
                          >
                            {(r.scoreDeltas.A ?? 0) >= 0 ? '+' : ''}
                            {r.scoreDeltas.A}
                          </span>
                          {(r.bagsDeltas.A ?? 0) > 0 && (
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginLeft: 6 }}>
                              (+{r.bagsDeltas.A}b)
                            </span>
                          )}
                        </td>
                        <td style={{ fontWeight: 800, fontSize: '0.94rem' }}>
                          {r.cumulativeScores.A}
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                            {r.cumulativeBags.A} bags
                          </div>
                        </td>
                        <td>
                          <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                            Bid {r.breakdown.B?.bidSummary} · Won {r.breakdown.B?.tricksWon}
                          </div>
                          <span
                            className={
                              (r.scoreDeltas.B ?? 0) >= 0 ? 'delta-pos' : 'delta-neg'
                            }
                          >
                            {(r.scoreDeltas.B ?? 0) >= 0 ? '+' : ''}
                            {r.scoreDeltas.B}
                          </span>
                          {(r.bagsDeltas.B ?? 0) > 0 && (
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginLeft: 6 }}>
                              (+{r.bagsDeltas.B}b)
                            </span>
                          )}
                        </td>
                        <td style={{ fontWeight: 800, fontSize: '0.94rem' }}>
                          {r.cumulativeScores.B}
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontWeight: 600 }}>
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
                            <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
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
      </div>
    </div>
  );
}
