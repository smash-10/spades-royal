import { formatRank, isRedSuit, SUIT_SYMBOL } from '../lib/virtualDeck';
import type { Card } from '../types/spades';

interface VirtualPlayCardProps {
  card: Card;
  size?: 'hand' | 'table' | 'mini';
  faceDown?: boolean;
  legal?: boolean;
  selected?: boolean;
  winner?: boolean;
  onClick?: () => void;
}

export function VirtualPlayCard({
  card,
  size = 'hand',
  faceDown = false,
  legal = true,
  selected = false,
  winner = false,
  onClick,
}: VirtualPlayCardProps) {
  if (faceDown) {
    return (
      <div
        className={`vcard vcard-${size} vcard-back`}
        aria-label="Face-down card"
      >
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
      <span className="vcard-corner top">
        <strong>{rankStr}</strong>
        <span>{symbol}</span>
      </span>

      <span className={`vcard-center ${isAceSpade ? 'ace-spade' : ''} ${isCourt ? 'court' : ''}`}>
        {isCourt ? (
          <span className="vcard-court-emblem">
            <span className="vcard-court-rank">{rankStr}</span>
            <span className="vcard-court-suit">{symbol}</span>
          </span>
        ) : (
          symbol
        )}
      </span>

      <span className="vcard-corner bottom">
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
    winner ? 'winner' : '',
  ]
    .filter(Boolean)
    .join(' ');

  if (onClick) {
    return (
      <button
        type="button"
        className={cls}
        disabled={!legal}
        onClick={onClick}
        aria-label={`${rankStr} of ${card.suit}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={cls} aria-label={`${rankStr} of ${card.suit}`}>
      {content}
    </div>
  );
}
