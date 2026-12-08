"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/", "Calculator"],
  ["/findings", "Findings"],
  ["/receipts", "Receipts"],
] as const;

export function Nav() {
  const path = usePathname() || "/";
  return (
    <nav>
      {LINKS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
