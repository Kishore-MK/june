"use client";

import { useEffect, useRef, useState } from "react";
import s from "./landing.module.css";

type State = "idle" | "copied" | "manual";

/** A line of text with a Copy button. Falls back to selecting the text when the clipboard is blocked. */
export function CopyLine({ text }: { text: string }) {
  const [state, setState] = useState<State>("idle");
  const textRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2500);
    return () => clearTimeout(t);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      const el = textRef.current;
      const selection = window.getSelection();
      if (el && selection) {
        const range = document.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      setState("manual");
    }
  }

  const label = state === "copied" ? "Copied" : state === "manual" ? "Selected" : "Copy";

  return (
    <div className={s.copy}>
      <code ref={textRef} className={s.copyText}>
        {text}
      </code>
      <button
        type="button"
        onClick={copy}
        className={s.copyBtn}
        data-state={state}
        aria-label={state === "idle" ? "Copy this line" : label}
      >
        {state === "copied" ? <CheckIcon /> : <CopyIcon />}
        {label}
      </button>
      <span className={s.srOnly} aria-live="polite">
        {state === "copied" ? "Copied to clipboard" : state === "manual" ? "Text selected" : ""}
      </span>
    </div>
  );
}

function CopyIcon() {
  return (
    <svg className={s.copyIcon} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect
        x="6.5"
        y="6.5"
        width="10"
        height="10"
        rx="2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M13 3.5H6A2.5 2.5 0 0 0 3.5 6v7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className={s.copyIcon} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path
        d="M4.5 10.5l3.5 3.5 7.5-8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
