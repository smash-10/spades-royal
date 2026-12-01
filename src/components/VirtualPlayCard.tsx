import { formatRank, isRedSuit, SUIT_SYMBOL } from '../lib/virtualDeck';
import type { Card } from '../types/spades';

interface VirtualPlayCardProps {
  card: Card;
  size?: 'hand' | 'table' | 'mini';
  faceDown?: boolean;
  legal?: boolean;
  selected?: boolean;
  queued?: boolean;
  winner?: boolean;
  style?: React.CSSProperties;
  onClick?: () => void;
}

export function VirtualPlayCard({
  card,
  size = 'hand',
  faceDown = false,
  legal = true,
  selected = false,
  queued = false,
  winner = false,
  style,
  onClick,
}: VirtualPlayCardProps) {
  if (faceDown) {
    return (
      <div className={`vcard vcard-${size} vcard-back`} style={style} aria-label="Face-down card">
        <div className="vcard-back-inner">♠</div>
      </div>
    );
  }

  const rankStr = formatRank(card.rank);
  const symbol = SUIT_SYMBOL[card.suit];
  const red = isRedSuit(card.suit);
  const isAceSpade = card.suit === 'spades' && card.rank === 14;
  const isCourt = card.rank >= 11 && card.rank <= 13;

  const content = (
    <>
      {queued && <span className="vcard-auto-tag">AUTO</span>}

      <span className="vcard-corner top">
        <strong>{rankStr}</strong>
        <span>{symbol}</span>
      </span>

      <span className={`vcard-center ${isAceSpade ? 'ace-spade' : ''} ${isCourt ? 'court' : ''}`}>
        {isCourt ? (
          <span className="vcard-court-emblem">
            <span className="vcard-court-crown">{card.rank === 13 ? '♚' : card.rank === 12 ? '♛' : '♞'}</span>
            <span className="vcard-court-suit">{symbol}</span>
          </span>
        ) : (
          symbol
        )}
      </span>

      <span className="vcard-corner bottom" aria-hidden="true">
        <strong>{rankStr}</strong>
        <span>{symbol}</span>
      </span>
    </>
  );

  const cls = [
    'vcard',
    `vcard-${size}`,
    red ? 'red' : 'black',
    isAceSpade ? 'ace-spade-card' : '',
    legal ? 'legal' : 'illegal',
    selected ? 'selected' : '',
    queued ? 'queued' : '',
    winner ? 'winner' : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (onClick) {
    return (
      <button
        type="button"
        className={cls}
        style={style}
        onClick={onClick}
        aria-label={`${rankStr} of ${card.suit}${queued ? ' (queued to auto-play)' : ''}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={cls} style={style} aria-label={`${rankStr} of ${card.suit}`}>
      {content}
    </div>
  );
}
