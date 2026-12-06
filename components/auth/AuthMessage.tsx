import type { ReactElement } from "react";
import { message } from "./styles";
import type { Notice } from "./authActions";

// Design doc palette: no blue/green hues, so info and success use the accent purple.
const colors = { error: "#b3261e", info: "#6432b3", success: "#6432b3" } as const;

/** One status or error line. Errors use role="alert" so screen readers announce them. */
export function AuthMessage({ notice }: { notice: Notice | undefined }): ReactElement | null {
  if (!notice) return null;
  return (
    <p role={notice.kind === "error" ? "alert" : "status"} className={`auth-message auth-message--${notice.kind}`} style={{ ...message, color: colors[notice.kind] }}>
      {notice.text}
    </p>
  );
}
