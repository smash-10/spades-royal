import { X } from 'lucide-react';
import type { TableQuickMessage } from '../types/spades';
import { AvatarBadge } from './AvatarBadge';

export const PREMADE_MESSAGES: { emoji: string; text: string }[] = [
  { emoji: '👏', text: 'Nice play!' },
  { emoji: '😱', text: 'Cutting my Ace?!' },
  { emoji: '🤝', text: 'Good luck, partner!' },
  { emoji: '♠️', text: 'Spades are coming!' },
  { emoji: '😅', text: 'Oops, my bad!' },
  { emoji: '🔥', text: "We're setting you!" },
];

export const FUN_EMOJIS: { emoji: string; label: string }[] = [
  { emoji: '😂', label: 'Laughing' },
  { emoji: '🔥', label: 'Fire' },
  { emoji: '😱', label: 'Shocked' },
  { emoji: '😎', label: 'Cool' },
  { emoji: '👏', label: 'Clap' },
  { emoji: '💀', label: 'Dead' },
];

interface QuickChatPickerProps {
  onSendMessage: (text: string, emoji: string, isEmojiOnly?: boolean) => void;
  onClose: () => void;
}

export function QuickChatPicker({ onSendMessage, onClose }: QuickChatPickerProps) {
  return (
    <div className="qchat-backdrop" onClick={onClose}>
      <div className="qchat-popover pop-in" onClick={(e) => e.stopPropagation()}>
        <div className="qchat-header">
          <span>Table Chat</span>
          <button type="button" className="icon-btn" style={{ width: 28, height: 28 }} onClick={onClose} aria-label="Close chat">
            <X size={15} />
          </button>
        </div>

        <div className="qchat-emoji-row">
          {FUN_EMOJIS.map((item) => (
            <button
              key={item.emoji}
              type="button"
              className="qchat-emoji-btn"
              title={item.label}
              aria-label={item.label}
              onClick={() => onSendMessage(item.emoji, item.emoji, true)}
            >
              {item.emoji}
            </button>
          ))}
        </div>

        <div className="qchat-msg-grid">
          {PREMADE_MESSAGES.map((m) => (
            <button
              key={m.text}
              type="button"
              className="qchat-msg-btn"
              onClick={() => onSendMessage(m.text, m.emoji, false)}
            >
              <span className="qchat-msg-emoji">{m.emoji}</span>
              <span>{m.text}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface TableSpeechBubbleProps {
  message: TableQuickMessage;
  slot: 'top' | 'left' | 'right' | 'bottom';
}

export function TableSpeechBubble({ message, slot }: TableSpeechBubbleProps) {
  return (
    <div
      key={message.id}
      className={`table-speech-bubble slot-${slot} ${message.isEmojiOnly ? 'emoji-only' : ''}`}
      role="status"
      aria-live="polite"
    >
      <div className="tsb-sender">
        <AvatarBadge avatarId={message.senderAvatar} size="xs" />
        <span>{message.senderName}</span>
      </div>
      {message.isEmojiOnly ? (
        <div className="tsb-big-emoji">{message.emoji}</div>
      ) : (
        <div className="tsb-body">
          {message.emoji && <span className="tsb-inline-emoji">{message.emoji}</span>}
          <span>{message.text}</span>
        </div>
      )}
    </div>
  );
}
