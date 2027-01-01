import type { SVGProps } from 'react';
import { FILAMENT, GLASS, SCREW, SHADE, SOCKET } from '@/components/noir/bulb-shapes';

/**
 * The Just Think mark: the game's hanging bulb, lit, with its zigzag filament
 * (thinking sideways, not straight). Simplified so it stays clear when small.
 */
export function LogoMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="99 66 192 192" aria-hidden="true" {...props}>
      <path d={SOCKET} fill="var(--page)" stroke="var(--bone)" strokeWidth={6} strokeLinejoin="round" />
      <path d={SCREW} fill="var(--bone)" />
      <path d="M174 116L216 112M174 126L216 122" stroke="var(--page)" strokeWidth={4} />
      <path d={GLASS} fill="var(--yellow)" />
      <path d={SHADE} fill="var(--yellow-shade)" />
      <path d={FILAMENT} fill="none" stroke="var(--page)" strokeWidth={9} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
