"use client";

import { useState } from "react";

/** Copies a prompt, for when a Claude link loses its text (for example after a sign-in page). */
export function CopyPrompt({ text, className }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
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
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
