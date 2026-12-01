import { useMemo } from 'react';

interface CelebrationBurstProps {
  activeKey: string | null;
  intensity?: 'normal' | 'victory';
}

const GLYPHS = ['♠', '♦', '♣', '♥', '★', '♠', '♠'];
const COLORS = ['#f7df8f', '#d8a93e', '#fff6dc', '#52d692', '#f39ca3'];

export function CelebrationBurst({ activeKey, intensity = 'normal' }: CelebrationBurstProps) {
  const particles = useMemo(() => {
    if (!activeKey) return [];
    const count = intensity === 'victory' ? 44 : 26;
    return Array.from({ length: count }, (_, i) => {
      const seed = (i * 9301 + 49297) % 233280;
      const rand1 = seed / 233280;
      const rand2 = ((i * 4253 + 12345) % 233280) / 233280;
      const rand3 = ((i * 7919 + 31337) % 233280) / 233280;
      return {
        id: `${activeKey}-${i}`,
        left: `${6 + rand1 * 88}%`,
        delay: `${(rand2 * 0.55).toFixed(2)}s`,
        duration: `${(1.8 + rand3 * 1.4).toFixed(2)}s`,
        drift: `${Math.round((rand2 - 0.5) * 140)}px`,
        spin: `${Math.round((rand1 - 0.5) * 540)}deg`,
        size: `${Math.round(14 + rand3 * 14)}px`,
        glyph: GLYPHS[i % GLYPHS.length],
        color: COLORS[i % COLORS.length],
      };
    });
  }, [activeKey, intensity]);

  if (!activeKey || particles.length === 0) return null;

  return (
    <div className="celebration-layer" aria-hidden="true">
      {particles.map((p) => (
        <span
          key={p.id}
          className="celebration-particle"
          style={
            {
              left: p.left,
              animationDelay: p.delay,
              animationDuration: p.duration,
              fontSize: p.size,
              color: p.color,
              '--drift': p.drift,
              '--spin': p.spin,
            } as React.CSSProperties
          }
        >
          {p.glyph}
        </span>
      ))}
    </div>
  );
}
