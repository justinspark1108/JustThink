import type { SVGProps } from 'react';

/** JustThink's brain mark (side view). Inherits color from `currentColor`. */
export function BrainLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M12.6 17.2H9.4C7.6 17.2 6.2 16.3 5.7 14.9C3.9 14.7 2.6 13.3 2.6 11.6C2.6 10.3 3.3 9.2 4.4 8.6C4.4 6.4 6.2 4.7 8.5 4.8C9.5 3.8 11.2 3.4 12.6 3.9C13.7 3.3 15.2 3.4 16.2 4.3C18.3 4.4 19.9 5.9 20.1 7.9C21.1 8.7 21.6 9.9 21.5 11.2C21.6 13.3 20.6 15.1 18.9 15.9C18.1 16.9 16.8 17.4 15.5 17.2" />
      <path d="M12.6 17.2L13.6 20.4H15.7L15.5 17.2" />
      <path d="M15.5 17.2C15.6 15.8 17.2 15 18.9 15.9" />
      <path d="M6 12.9C7.9 13.1 10.2 12.6 11.6 11.4C12.8 10.4 14.6 10.6 15.6 11.6" />
      <path d="M12.6 3.9C12.3 5.4 13.3 6.5 12.8 8.2" />
      <path d="M4.4 8.6C5.8 8.4 7.3 8.9 8 10" />
      <path d="M16.6 7.4C16.4 8.6 17.4 9.6 18.8 9.6" />
    </svg>
  );
}
