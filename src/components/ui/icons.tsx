// Line icons as drawn on the design canvas: 22 to 24px, 1.5 to 2px stroke, currentColor.
import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function base({ size = 22, ...rest }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false,
    ...rest,
  };
}

export const BellIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={1.8}>
    <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9" />
    <path d="M10 19a2 2 0 0 0 4 0" />
  </svg>
);

export const PlusIcon = (p: IconProps) => (
  <svg {...base({ size: 24, ...p })} strokeWidth={1.8}>
    <rect x="3" y="3" width="18" height="18" rx="5" />
    <path d="M12 8v8M8 12h8" />
  </svg>
);

export const BackIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={2}>
    <path d="M15 5l-7 7 7 7" />
  </svg>
);

export const ChevronIcon = (p: IconProps) => (
  <svg {...base({ size: 18, ...p })} strokeWidth={1.5}>
    <path d="M9 6l6 6-6 6" />
  </svg>
);

export const GearIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={1.8}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </svg>
);

export const ReplyIcon = (p: IconProps) => (
  <svg {...base({ size: 23, ...p })} strokeWidth={1.8}>
    <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
  </svg>
);

export const ShareIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={1.8}>
    <path d="M22 3 11 13M22 3l-7 18-4-8-8-4z" />
  </svg>
);

export const PersonIcon = (p: IconProps) => (
  <svg {...base({ size: 16, ...p })} strokeWidth={1.8}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c1-4.4 4.2-6.5 8-6.5s7 2.1 8 6.5" />
  </svg>
);

export const PlayIcon = (p: IconProps) => (
  <svg {...base({ size: 12, ...p })} fill="currentColor" stroke="none">
    <path d="M7 4v16l13-8z" />
  </svg>
);

export const SaveIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={1.8}>
    <path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.5L5 21V4.5a1 1 0 0 1 1-1Z" />
  </svg>
);

export const PhotoIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={1.75}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="M21 16l-5-5-8 8" />
  </svg>
);

export const MicIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={1.75}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
);

// POST-SHEET (Reviewer, 25 Dec): the post's choices in a sheet.
export const RepostIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={1.8}>
    <path d="M4 9V8a3 3 0 0 1 3-3h11l-3-3M20 15v1a3 3 0 0 1-3 3H6l3 3" />
  </svg>
);
export const FollowIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={1.8}>
    <circle cx="10" cy="8" r="3.5" />
    <path d="M3.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5M19 8v6M16 11h6" />
  </svg>
);
export const MuteIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={1.8}>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    <path d="M16 9.5l5 5M21 9.5l-5 5" />
  </svg>
);
export const HideIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={1.8}>
    <path d="M3 12s3.5-6 9-6c1.6 0 3 .5 4.2 1.2M21 12s-3.5 6-9 6c-1.6 0-3-.5-4.2-1.2M4 4l16 16" />
  </svg>
);
export const FlagIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={1.8}>
    <path d="M5 21V4.5M5 4.5h11l-2 4 2 4H5" />
  </svg>
);
export const TrashIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={1.8}>
    <path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5" />
  </svg>
);
export const TickIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={2.2}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
