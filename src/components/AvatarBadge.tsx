import { getAvatar } from '../lib/avatars';

interface AvatarBadgeProps {
  avatarId?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

const SIZES = {
  xs: { wh: 26, font: '0.82rem', ring: 2 },
  sm: { wh: 38, font: '1.15rem', ring: 2.5 },
  md: { wh: 52, font: '1.55rem', ring: 3 },
  lg: { wh: 64, font: '1.95rem', ring: 3.5 },
};

export function AvatarBadge({ avatarId, size = 'md' }: AvatarBadgeProps) {
  const av = getAvatar(avatarId);
  const dim = SIZES[size];
  return (
    <span
      className="avatar-badge-outer"
      aria-label={av.label}
      style={{
        width: dim.wh,
        height: dim.wh,
        padding: dim.ring,
      }}
    >
      <span
        className="avatar-badge-inner"
        style={{
          fontSize: dim.font,
          background: `radial-gradient(circle at 32% 28%, rgba(255,255,255,0.22), transparent 55%), ${av.bg}`,
          color: av.accent,
        }}
      >
        {av.glyph}
      </span>
    </span>
  );
}
