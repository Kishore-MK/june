import { useId } from "react";

/** June's mark: a sun rising over a horizon. Decorative; pair it with visible text. */
export function SunMark({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId();
  const sun = `${id}-sun`;
  const sky = `${id}-sky`;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={sun} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFC25C" />
          <stop offset="1" stopColor="#E0531F" />
        </linearGradient>
        <clipPath id={sky}>
          <rect width="64" height="43" />
        </clipPath>
      </defs>
      <rect width="64" height="64" rx="18" fill="#1F1A17" />
      <circle cx="32" cy="43" r="19" fill={`url(#${sun})`} clipPath={`url(#${sky})`} />
      <rect x="12" y="46" width="40" height="4" rx="2" fill="#FBF6EE" />
    </svg>
  );
}
