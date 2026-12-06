// Shared layout styles. Rule for 360px-1920px (Requirement 7.1): no fixed width above the column,
// every box is border-box with min-width 0, long text wraps. Checked statically in tests/ui-auth/layout.test.ts.
// Only layout lives here; colors, borders, radius and focus rings come from the classes in components/ui.css
// (an inline padding or font here would override them).
import type { CSSProperties } from "react";

export const page: CSSProperties = {
  boxSizing: "border-box",
  width: "100%",
  maxWidth: 480,
  minWidth: 0,
  margin: "0 auto",
  display: "flex",
  flexDirection: "column",
  gap: 24,
  overflowWrap: "anywhere",
};

export const form: CSSProperties = { display: "flex", flexDirection: "column", gap: 16, minWidth: 0, width: "100%" };
export const field: CSSProperties = { display: "flex", flexDirection: "column", gap: 6, minWidth: 0 };
export const input: CSSProperties = { boxSizing: "border-box", width: "100%", minWidth: 0, maxWidth: "100%" };
export const button: CSSProperties = { boxSizing: "border-box", maxWidth: "100%", minWidth: 0 };
export const row: CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", minWidth: 0 };
export const message: CSSProperties = { margin: 0, padding: "8px 12px", overflowWrap: "anywhere", minWidth: 0 };
