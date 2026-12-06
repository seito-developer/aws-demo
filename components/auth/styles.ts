// Shared layout styles. Rule for 360px-1920px (Requirement 7.1): no fixed width above the column,
// every box is border-box with min-width 0, long text wraps. Checked statically in tests/ui-auth/layout.test.ts.
import type { CSSProperties } from "react";

export const page: CSSProperties = {
  boxSizing: "border-box",
  width: "100%",
  maxWidth: 480,
  minWidth: 0,
  margin: "0 auto",
  padding: 16,
  display: "flex",
  flexDirection: "column",
  gap: 16,
  overflowWrap: "anywhere",
};

export const form: CSSProperties = { display: "flex", flexDirection: "column", gap: 12, minWidth: 0, width: "100%" };
export const field: CSSProperties = { display: "flex", flexDirection: "column", gap: 4, minWidth: 0 };
export const input: CSSProperties = { boxSizing: "border-box", width: "100%", minWidth: 0, maxWidth: "100%", padding: 8, fontSize: 16 };
export const button: CSSProperties = { boxSizing: "border-box", maxWidth: "100%", minWidth: 0, padding: "8px 12px", fontSize: 16 };
export const row: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", minWidth: 0 };
export const message: CSSProperties = { margin: 0, padding: 8, overflowWrap: "anywhere", minWidth: 0 };
