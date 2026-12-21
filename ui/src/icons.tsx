// Small inline icons (no icon library, keeps the single-file bundle lean). Decorative: aria-hidden.
import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function Svg({ children, ...props }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={18}
      height={18}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  );
}

export function XLogo(props: IconProps) {
  return (
    <Svg stroke="none" fill="currentColor" {...props}>
      <path d="M17.75 3h3.07l-6.7 7.66L22 21h-6.17l-4.83-6.32L5.47 21H2.4l7.17-8.2L2 3h6.33l4.37 5.78L17.75 3Zm-1.08 16.17h1.7L7.4 4.74H5.58l11.09 14.43Z" />
    </Svg>
  );
}

export function InstagramLogo(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.5" cy="6.5" r="0.6" fill="currentColor" />
    </Svg>
  );
}

export function Sparkle(props: IconProps) {
  return (
    <Svg stroke="none" fill="currentColor" {...props}>
      <path d="M12 2.5c.4 3.9 1.9 6.6 7.5 7.5-5.6.9-7.1 3.6-7.5 7.5-.4-3.9-1.9-6.6-7.5-7.5 5.6-.9 7.1-3.6 7.5-7.5Z" />
      <path d="M19 15.5c.2 1.7.8 2.6 2.5 3-1.7.3-2.3 1.3-2.5 3-.2-1.7-.8-2.7-2.5-3 1.7-.4 2.3-1.3 2.5-3Z" />
    </Svg>
  );
}

export function Flame(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 22c4 0 7-2.7 7-6.6 0-3.9-2.8-6.4-4.3-9.4-.4 2.1-1.5 3.4-2.9 4.2C11.6 7.4 10.4 4.4 8 2c.2 3.6-3 6.4-3 10.8C5 18.6 8 22 12 22Z" />
    </Svg>
  );
}

export function Leaf(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 21c0-9 5-15 15-16 0 10-6 15-15 16Z" />
      <path d="M5 21 13 13" />
    </Svg>
  );
}

export function Check(props: IconProps) {
  return (
    <Svg strokeWidth={2.5} {...props}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Svg>
  );
}

export function Chili(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M15 6c3 0 5 2 5 5 0 6-7 10-15 10 3-2 5-5 6-9 .6-2.5 1.9-6 4-6Z" />
      <path d="M15 6c0-2 1-3 3-3" />
    </Svg>
  );
}

export function Scissors(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12" />
    </Svg>
  );
}

export function Close(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
  );
}

export function Expand(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
    </Svg>
  );
}

export function Collapse(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 14h6v6M20 10h-6V4M10 14l-7 7M14 10l7-7" />
    </Svg>
  );
}

export function Lightbulb(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1.1 2.2h5c.1-1 .5-1.7 1.1-2.2A6 6 0 0 0 12 3Z" />
    </Svg>
  );
}

export function ChevronRight(props: IconProps) {
  return (
    <Svg strokeWidth={2} {...props}>
      <path d="m9 5 7 7-7 7" />
    </Svg>
  );
}

/** A line going up: the trend an idea rides. */
export function TrendUp(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m3 17 6-6 4 4 8-8" />
      <path d="M15 7h6v6" />
    </Svg>
  );
}

/** A person outline: the avatar when June doesn't know the creator's handle. */
export function Person(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
    </Svg>
  );
}
