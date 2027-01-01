import { useId } from 'react';
import { cn } from '@/lib/utils';
import {
  FILAMENT, GLASS, HIGHLIGHT, RIM_LEFT, RIM_RIGHT, SCREW, SCREW_SHADE, SHADE, SOCKET, THREADS,
} from './bulb-shapes';

interface NoirBulbProps {
  /** 0 is off, 4 is fully lit. Colours per level live in globals.css. */
  level: number;
  /** Goes up by one for each judged answer; each change swings and flickers the bulb once. */
  beat?: number;
  /** An answer is being judged right now. */
  checking?: boolean;
  /** Just solved: one extra swell of light. */
  bloom?: boolean;
  className?: string;
}

const CORD_TWISTS = [20, 28, 36, 44, 52, 60, 68, 76, 84].map(y => `M190 ${y}L200 ${y - 7}`).join('');

/** The hanging bulb that brightens as answers get closer. Decorative: results are also given as text. */
export function NoirBulb({ level, beat = 0, checking = false, bloom = false, className }: NoirBulbProps) {
  const glowId = `glow-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg
      viewBox="0 48 390 226"
      width={390}
      height={226}
      aria-hidden="true"
      data-level={level}
      // Alternating names restart the same animation for every answer.
      data-beat={beat === 0 ? 'rest' : beat % 2 ? 'a' : 'b'}
      data-checking={checking || undefined}
      data-bloom={bloom || undefined}
      className={cn('noir-bulb', className)}
    >
      <defs>
        <radialGradient id={glowId}>
          <stop offset="0" stopColor="#ffd25a" stopOpacity={0.95} />
          <stop offset="0.3" stopColor="#ffc22e" stopOpacity={0.55} />
          <stop offset="0.62" stopColor="#e09a1a" stopOpacity={0.17} />
          <stop offset="1" stopColor="#e09a1a" stopOpacity={0} />
        </radialGradient>
      </defs>
      <g className="bulb-swing">
        <g className="bulb-flicker">
          <g className="bulb-bloom">
            <circle className="bulb-glow" cx={195} cy={203} r={190} fill={`url(#${glowId})`} />
          </g>
        </g>

        <path d="M195 -220V80" stroke="#09090b" strokeWidth={11} />
        <path d="M195 -220V80" stroke="#8d8672" strokeWidth={5} />
        <path d={CORD_TWISTS} stroke="#09090b" strokeWidth={2.6} />

        {/* Unlit bulb, always there underneath */}
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={GLASS} fill="#0b0b0d" />
          <path d={FILAMENT} stroke="#7d7d85" strokeWidth={3.6} />
          <path d={HIGHLIGHT} fill="#8d8d94" />
          <path d={RIM_LEFT} stroke="#b4b4bb" strokeWidth={2.4} />
          <path d={RIM_RIGHT} stroke="#5d5d64" strokeWidth={2} />
        </g>

        {/* The same bulb, lit */}
        <g className="bulb-flicker">
          <g className="bulb-lit" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path className="bulb-glass" d={GLASS} stroke="#09090b" strokeWidth={5} />
            <path className="bulb-shade" d={SHADE} />
            <path d="M188 140V172M202 140V172" stroke="#09090b" strokeOpacity={0.45} strokeWidth={2} />
            <path className="bulb-heat" d={FILAMENT} strokeWidth={10} />
            <path className="bulb-wire" d={FILAMENT} strokeWidth={4} />
            <path d={HIGHLIGHT} fill="#fff" fillOpacity={0.9} />
          </g>
        </g>

        <path className="bulb-screw" d={SCREW} stroke="#09090b" strokeWidth={3} />
        <path d={SCREW_SHADE} fill="#09090b" />
        <path d={THREADS} stroke="#09090b" strokeWidth={3} />
        <path className="bulb-socket" d={SOCKET} fill="#09090b" strokeWidth={2} />
      </g>
    </svg>
  );
}
