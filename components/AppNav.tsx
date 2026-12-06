"use client";
// Navigation shared by Chat_Page, Session_List_Page and Settings_Page (task 10.3, Requirements 9.3, 9.4).
import Link from "next/link";
import { usePathname } from "next/navigation";

export const NAV_LINKS = [
  { href: "/chat", label: "チャット" },
  { href: "/conversations", label: "会話一覧" },
  { href: "/settings", label: "設定" },
] as const;

export function AppNav() {
  const pathname = usePathname() ?? "";
  return (
    <header className="app-header">
      <span className="brand">
        <span className="brand__mark" aria-hidden="true">AI</span>
        <span>AI チャット</span>
      </span>
      <nav className="app-nav" aria-label="メインメニュー">
        {NAV_LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className="app-nav__link"
            aria-current={pathname === l.href || pathname.startsWith(`${l.href}/`) ? "page" : undefined}
          >
            {l.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}
