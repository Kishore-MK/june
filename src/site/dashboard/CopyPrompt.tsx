"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon } from "./icons";

/**
 * Copies a prompt, for when a Claude link loses its text (for example after a sign-in page).
 * `compact` shows only the icon; the accessible name always says what it does.
 */
export function CopyPrompt({
  text,
  className,
  compact = false,
  label = "Copy",
}: {
  text: string;
  className?: string;
  compact?: boolean;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      data-copied={copied ? "" : undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          setCopied(false);
        }
      }}
      aria-label={copied ? "Copied" : "Copy the message"}
      title={compact ? "Copy the message" : undefined}
    >
      {copied ? <CheckIcon size={18} /> : <CopyIcon size={18} />}
      {compact ? null : <span>{copied ? "Copied" : label}</span>}
    </button>
  );
}
