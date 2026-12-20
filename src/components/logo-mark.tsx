import { useId, type SVGProps } from 'react';

// Teardrop lightbulb whose filament is a zigzag path: thinking sideways, not straight.
const FILAMENT = 'M478 592L398 418L480 510L512 340L545 510L627 418L548 592';
const GLASS =
  'M465 612C380 560 317 480 317 380C317 255 405 168 512 168C619 168 707 255 707 380C707 480 644 560 559 612';

/** The Just Think lightbulb mark, in the brand yellows. */
export function LogoMark(props: SVGProps<SVGSVGElement>) {
  const maskId = `bulb-base-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="182 150 660 660" aria-hidden="true" {...props}>
      <mask id={maskId}>
        <rect x="452" y="618" width="120" height="40" rx="12" fill="#fff" />
        <rect x="464" y="660" width="96" height="98" rx="10" fill="#fff" />
        <path d="M468 688H556M468 712H556M468 736H556" stroke="#000" strokeWidth={10} strokeLinecap="round" />
        <rect x="486" y="764" width="52" height="20" rx="10" fill="#fff" />
      </mask>
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d={FILAMENT} stroke="var(--yellow-glow)" strokeOpacity={0.35} strokeWidth={72} />
        <path d={GLASS} stroke="var(--yellow)" strokeWidth={26} />
        <path d={FILAMENT} stroke="var(--yellow-glow)" strokeWidth={34} />
      </g>
      <rect x="440" y="610" width="144" height="180" fill="var(--yellow)" mask={`url(#${maskId})`} />
    </svg>
  );
}
