import type { ReactElement } from "react";
import { message } from "./styles";
import type { Notice } from "./authActions";

const colors = { error: "#b00020", info: "#1a4f8b", success: "#1b6e2d" } as const;

/** One status or error line. Errors use role="alert" so screen readers announce them. */
export function AuthMessage({ notice }: { notice: Notice | undefined }): ReactElement | null {
  if (!notice) return null;
  return (
    <p role={notice.kind === "error" ? "alert" : "status"} style={{ ...message, color: colors[notice.kind] }}>
      {notice.text}
    </p>
  );
}
