import { memo } from 'react';

const DOTS = Array.from({ length: 256 }, (_, i) => {
  const ring = Math.floor(i / 32), a = ((i % 32) + (ring % 2) / 2) / 32 * Math.PI * 2, r = 24 + ring * 10.2;
  // Where the dot starts when the seal gathers on scroll: further out and further round.
  const b = a + (ring % 2 ? 1 : -1) * (0.5 + ((i * 37) % 32) / 40), s = r * 1.12 + ((i * 53) % 29);
  return { dx: s * Math.sin(b) - r * Math.sin(a), dy: r * Math.cos(a) - s * Math.cos(b), x: 100 + r * Math.sin(a), y: 100 - r * Math.cos(a), big: 1.75 + ring * 0.36, small: 0.55 + ring * 0.1 };
});

/** The 256 bits of a fingerprint as a round seal: 8 rings of 32 dots, a filled dot for each 1. */
export const Print = memo(function Print({ hash, size, label, scatter }: { hash: string; size?: number; label?: string; scatter?: boolean }) {
  const h = hash.replace(/^0x/, '').padEnd(64, '0');
  return (
    <svg className={scatter ? 'print scatter' : 'print'} viewBox="0 0 200 200" width={size} height={size} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {DOTS.map((d, i) => {
        const on = (parseInt(h[i >> 2]!, 16) >> (3 - (i & 3))) & 1;
        return <circle key={i} cx={d.x} cy={d.y} r={d.big} style={{ transform: `scale(${on ? 1 : d.small / d.big})`, opacity: on ? 1 : 0.38, ...(scatter && { '--dx': `${d.dx.toFixed(1)}px`, '--dy': `${d.dy.toFixed(1)}px` }) }} />;
      })}
    </svg>
  );
});
