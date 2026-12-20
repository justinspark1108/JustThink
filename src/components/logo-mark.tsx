import { useId, type SVGProps } from 'react';

// Lightbulb whose filament is a zigzag path: thinking sideways, not straight.
const FILAMENT = 'M463 625L400 425L485 522L512 345L540 522L625 425L568 625';

/** The Just Think lightbulb mark, in the brand ambers. */
export function LogoMark(props: SVGProps<SVGSVGElement>) {
  const maskId = `bulb-base-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="240 170 544 560" aria-hidden="true" {...props}>
      <mask id={maskId}>
        <rect x="468" y="630" width="88" height="92" rx="12" fill="#fff" />
        <path d="M468 673H556M468 705H556" stroke="#000" strokeWidth={11} />
      </mask>
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={FILAMENT} stroke="var(--amber-glow)" strokeOpacity={0.35} strokeWidth={72} />
        <circle cx="512" cy="418" r="224" stroke="var(--amber)" strokeWidth={28} />
        <path d={FILAMENT} stroke="var(--amber-glow)" strokeWidth={34} />
      </g>
      <rect x="468" y="630" width="88" height="92" fill="var(--amber)" mask={`url(#${maskId})`} />
    </svg>
  );
}
