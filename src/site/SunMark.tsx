import { useId } from "react";

/** June's mark: a white rising sun in the brand-gradient circle. Decorative; pair it with text. */
export function SunMark({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId();
  const grad = `${id}-sun`;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={grad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FF8A4C" />
          <stop offset="1" stopColor="#FF5E8A" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="24" fill={`url(#${grad})`} />
      <path d="M16.5 30.5a7.5 7.5 0 0 1 15 0z" fill="#fff" />
      <g stroke="#fff" strokeWidth="2.6" strokeLinecap="round" fill="none">
        <path d="M12.5 34h23M24 15.5v3.4M14.6 19.6l2.4 2.4M33.4 19.6l-2.4 2.4" />
      </g>
    </svg>
  );
}
