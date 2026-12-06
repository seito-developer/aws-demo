"use client";
// Copies one assistant message to the clipboard (Requirement 7.6).
import { useState } from "react";

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <button type="button" className="btn btn--small btn--ghost" onClick={copy} aria-label="この回答をコピー">
      {copied ? "コピーしました" : "コピー"}
    </button>
  );
}
