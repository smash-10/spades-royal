import { useRef, useState } from 'react';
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
  onSwipeUp?: () => void;
}

const SWIPE_PLAY_THRESHOLD_PX = 42;
const TAP_SLOP_PX = 12;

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
  onSwipeUp,
}: VirtualPlayCardProps) {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const startRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const swipedRef = useRef(false);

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

  const swipeReady = dragY <= -SWIPE_PLAY_THRESHOLD_PX;

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!onSwipeUp) return;
    swipedRef.current = false;
    startRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if unsupported
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const start = startRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    const dy = e.clientY - start.y;
    const dx = Math.abs(e.clientX - start.x);

    // Only engage upward card drag when moving primarily upward
    if (dy < -TAP_SLOP_PX && Math.abs(dy) >= dx * 0.7) {
      setIsDragging(true);
      const clamped = Math.max(-96, Math.min(0, dy));
      setDragY(clamped);
    } else if (isDragging) {
      setDragY(Math.max(-96, Math.min(0, dy)));
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const start = startRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    const dy = e.clientY - start.y;
    startRef.current = null;

    if (!cancelled && isDragging && dy <= -SWIPE_PLAY_THRESHOLD_PX) {
      swipedRef.current = true;
      setIsDragging(false);
      setDragY(0);
      onSwipeUp?.();
      return;
    }

    if (isDragging) {
      swipedRef.current = true;
    }
    setIsDragging(false);
    setDragY(0);
  };

  const handleClick = () => {
    if (swipedRef.current) {
      swipedRef.current = false;
      return;
    }
    onClick?.();
  };

  const content = (
    <>
      {queued && !isDragging && <span className="vcard-auto-tag">AUTO</span>}
      {isDragging && swipeReady && <span className="vcard-auto-tag swipe-ready">RELEASE ▲</span>}

      <span className="vcard-corner top">
        <strong>{rankStr}</strong>
        <span>{symbol}</span>
      </span>

      <span className={`vcard-center ${isAceSpade ? 'ace-spade' : ''} ${isCourt ? 'court' : ''}`}>
        {isCourt ? (
          <span className="vcard-court-emblem">
            <span className="vcard-court-crown">
              {card.rank === 13 ? '♚' : card.rank === 12 ? '♛' : '♞'}
            </span>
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
    isDragging ? 'dragging' : '',
    swipeReady ? 'swipe-ready' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const mergedStyle: React.CSSProperties = isDragging
    ? {
        ...style,
        transform: `translate3d(0, ${dragY}px, 0) scale(1.06)`,
      }
    : { ...style };

  if (onClick || onSwipeUp) {
    return (
      <button
        type="button"
        className={cls}
        style={mergedStyle}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointer(e, false)}
        onPointerCancel={(e) => finishPointer(e, true)}
        onClick={handleClick}
        aria-label={`${rankStr} of ${card.suit}${queued ? ' (queued to auto-play)' : ''}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={cls} style={mergedStyle} aria-label={`${rankStr} of ${card.suit}`}>
      {content}
    </div>
  );
}
