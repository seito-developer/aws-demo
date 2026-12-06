import type { ReactNode } from "react";
// Global look for every page, including the public Auth_Page that has no layout of its own.
import "../components/ui.css";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
