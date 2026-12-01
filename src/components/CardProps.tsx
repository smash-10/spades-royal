interface MiniCardFanProps {
  active?: boolean;
  compact?: boolean;
}

export function MiniCardFan({ active = false, compact = false }: MiniCardFanProps) {
  const count = compact ? 3 : 5;
  return (
    <div className={`mini-card-fan ${active ? 'active' : ''} ${compact ? 'compact' : ''}`} aria-hidden="true">
      {Array.from({ length: count }, (_, idx) => {
        const mid = (count - 1) / 2;
        const offset = idx - mid;
        return (
          <span
            key={idx}
            className="mini-card-back"
            style={{
              transform: `rotate(${offset * (active ? 10 : 7)}deg) translateY(${Math.abs(offset) * 1.6}px)`,
              zIndex: idx,
            }}
          />
        );
      })}
    </div>
  );
}

export function CenterTrickFan() {
  const cards = [
    { rank: 'Q', suit: '♥', red: true, rot: -18, tx: -26, ty: 6 },
    { rank: '10', suit: '♦', red: true, rot: -6, tx: -9, ty: 0 },
    { rank: 'K', suit: '♣', red: false, rot: 7, tx: 9, ty: 1 },
    { rank: 'A', suit: '♠', red: false, rot: 19, tx: 26, ty: 7, ace: true },
  ];

  return (
    <div className="center-trick-fan" aria-hidden="true">
      {cards.map((c, i) => (
        <div
          key={i}
          className={`mini-play-card ${c.red ? 'red' : 'black'} ${c.ace ? 'ace-spade' : ''}`}
          style={{
            transform: `translate(${c.tx}px, ${c.ty}px) rotate(${c.rot}deg)`,
            zIndex: i + 1,
          }}
        >
          <span className="mpc-corner">
            {c.rank}
            <small>{c.suit}</small>
          </span>
          <span className="mpc-center">{c.suit}</span>
        </div>
      ))}
    </div>
  );
}

export function PlayingCardNumButton({
  value,
  suit = '♠',
  selected = false,
  disabled = false,
  title,
  onClick,
}: {
  value: number;
  suit?: '♠' | '♦';
  selected?: boolean;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`card-num-btn ${selected ? 'selected' : ''} ${suit === '♦' ? 'red-suit' : ''}`}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      <span className="cnb-pip top">{suit}</span>
      <span className="cnb-val">{value}</span>
      <span className="cnb-pip bottom">{suit}</span>
    </button>
  );
}
