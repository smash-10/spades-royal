import type { AvatarOption } from '../types/spades';

export const AVATARS: AvatarOption[] = [
  // Fun & Silly Club Icons
  { id: 'unicorn', label: 'Unicorn', glyph: '🦄', bg: '#2c1938', accent: '#f6d67a' },
  { id: 'beer', label: 'Cold One', glyph: '🍺', bg: '#3b240c', accent: '#f8d26b' },
  { id: 'golf', label: 'Golf Club', glyph: '⛳', bg: '#0f3f26', accent: '#9df0be' },
  { id: 'shark', label: 'Card Shark', glyph: '🦈', bg: '#112c42', accent: '#8dd4ff' },
  { id: 'whiskey', label: 'On Rocks', glyph: '🥃', bg: '#3b1e10', accent: '#f2be72' },
  { id: 'cowboy', label: 'Wild Card', glyph: '🤠', bg: '#3a2212', accent: '#f5d27a' },
  { id: 'pizza', label: 'Slice', glyph: '🍕', bg: '#451c12', accent: '#ffc278' },
  { id: 'taco', label: 'Taco', glyph: '🌮', bg: '#1b3b1e', accent: '#f8d86c' },
  { id: 'flamingo', label: 'Flamingo', glyph: '🦩', bg: '#47182b', accent: '#ffb3cc' },
  { id: 'glasses', label: 'Cool Cat', glyph: '🕶️', bg: '#1b2029', accent: '#e8c468' },
  { id: 'rocket', label: 'Send It', glyph: '🚀', bg: '#16233d', accent: '#99c9ff' },
  { id: 'alien', label: 'Space Ace', glyph: '👽', bg: '#103630', accent: '#8df5cb' },

  // Classic Club Emblems
  { id: 'spade-gold', label: 'Ace', glyph: '♠', bg: '#163524', accent: '#e7c56b' },
  { id: 'crown-royal', label: 'Crown', glyph: '👑', bg: '#2b1b12', accent: '#f0c969' },
  { id: 'diamond-ruby', label: 'Diamond', glyph: '♦', bg: '#4b141e', accent: '#f4a3a8' },
  { id: 'club-emerald', label: 'Clover', glyph: '♣', bg: '#0f3629', accent: '#80e0b2' },
  { id: 'heart-velvet', label: 'Heart', glyph: '♥', bg: '#4a1826', accent: '#f7b2c4' },
  { id: 'knight-navy', label: 'Knight', glyph: '♞', bg: '#142942', accent: '#8ec5f8' },
  { id: 'star-brass', label: 'VIP Star', glyph: '⭐', bg: '#332814', accent: '#f5d27a' },
  { id: 'rook-slate', label: 'Rook', glyph: '♜', bg: '#222b33', accent: '#cbd7e3' },
];

export function getAvatar(id: string | undefined): AvatarOption {
  return AVATARS.find((a) => a.id === id) ?? AVATARS[0];
}

export async function hashPin(pin: string): Promise<string> {
  const clean = pin.trim();
  if (!clean) return '';
  const data = new TextEncoder().encode(`spades-royal-v1:${clean}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16)}`;
}
