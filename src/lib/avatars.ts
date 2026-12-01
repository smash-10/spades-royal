import type { AvatarOption } from '../types/spades';

export const AVATARS: AvatarOption[] = [
  { id: 'spade-gold', label: 'Ace of Spades', glyph: '♠', bg: '#163524', accent: '#e7c56b' },
  { id: 'crown-royal', label: 'Royal Crown', glyph: '♛', bg: '#2b1b12', accent: '#f0c969' },
  { id: 'diamond-ruby', label: 'Crimson Diamond', glyph: '♦', bg: '#4b141e', accent: '#f4a3a8' },
  { id: 'club-emerald', label: 'Emerald Club', glyph: '♣', bg: '#0f3629', accent: '#80e0b2' },
  { id: 'heart-velvet', label: 'Velvet Heart', glyph: '♥', bg: '#4a1826', accent: '#f7b2c4' },
  { id: 'knight-navy', label: 'Midnight Knight', glyph: '♞', bg: '#142942', accent: '#8ec5f8' },
  { id: 'star-brass', label: 'High Roller', glyph: '★', bg: '#332814', accent: '#f5d27a' },
  { id: 'rook-slate', label: 'Iron Rook', glyph: '♜', bg: '#222b33', accent: '#cbd7e3' },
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
  // Fallback simple deterministic hash for non-HTTPS local IP contexts
  let h = 2166136261;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 16777619);
  }
  return `fnv-${(h >>> 0).toString(16)}`;
}
