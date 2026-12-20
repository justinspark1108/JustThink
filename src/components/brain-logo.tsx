import { useId, type SVGProps } from 'react';

// Two hemispheres (front view) with maze channels cut out of them.
const HEMISPHERES =
  'M11.2 3.4C9.8 2.5 7.8 2.3 6.2 3C3.6 4 1.8 6.6 1.8 9.6C1.8 11.4 2.4 12.8 2.7 13.9C2.6 15.6 3.4 17.4 4.9 18.6C6.6 20 9 20.8 11.2 20.4ZM12.8 3.4C14.2 2.5 16.2 2.3 17.8 3C20.4 4 22.2 6.6 22.2 9.6C22.2 11.4 21.6 12.8 21.3 13.9C21.4 15.6 20.6 17.4 19.1 18.6C17.4 20 15 20.8 12.8 20.4Z';
const MAZE_WALLS =
  'M6.6 2.2V7.63M9.1 4.91V13.06M4.1 13.06V15.77M6.6 15.77V18.49M9.1 18.49V21.2M1.6 4.91H4.1M4.1 7.63H6.6M1.6 10.34H9.1M4.1 13.06H6.6M6.6 15.77H11.6M1.6 18.49H4.1M14.9 2.2V4.91M19.9 4.91V7.63M17.4 7.63V10.34M19.9 10.34V13.06M14.9 13.06V18.49M17.4 18.49V21.2M14.9 4.91H19.9M12.4 7.63H17.4M14.9 10.34H19.9M17.4 13.06H19.9M17.4 15.77H22.4';

/** JustThink's maze-brain mark. Inherits color from `currentColor`; the maze channels are transparent. */
export function BrainLogo(props: SVGProps<SVGSVGElement>) {
  const maskId = `brain-maze-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true" {...props}>
      <mask id={maskId}>
        <path fill="#fff" d={HEMISPHERES} />
        <path d={MAZE_WALLS} fill="none" stroke="#000" strokeWidth={1.05} strokeLinecap="square" />
      </mask>
      <rect width="24" height="24" fill="currentColor" mask={`url(#${maskId})`} />
    </svg>
  );
}
