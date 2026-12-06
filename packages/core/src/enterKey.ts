export type EnterKeyAction = "send" | "newline" | "none";

// Requirement 7.2, 7.3, 7.4
export function decideEnterKey(e: {
  key: string;
  shiftKey: boolean;
  isComposing: boolean;
}): EnterKeyAction {
  if (e.isComposing || e.key !== "Enter") return "none";
  return e.shiftKey ? "newline" : "send";
}
