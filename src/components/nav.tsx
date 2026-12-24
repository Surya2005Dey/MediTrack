"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  Bell,
  FileDown,
  LayoutDashboard,
  Menu,
  Package,
  Pill,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  X,
} from "lucide-react";

const LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/sales", label: "Sell", icon: ShoppingCart },
  { href: "/inventory", label: "Inventory", icon: Pill },
  { href: "/purchases", label: "Stock in", icon: Package },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/suppliers", label: "Suppliers", icon: Truck },
  { href: "/reports", label: "Reports", icon: FileDown, ownerOnly: true },
  { href: "/team", label: "Team", icon: Users, ownerOnly: true },
  { href: "/settings", label: "Settings", icon: Settings, ownerOnly: true },
];

export function Nav({ isOwner, unread }: { isOwner: boolean; unread: number }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-1" aria-label="Main">
      {LINKS.filter((l) => isOwner || !l.ownerOnly).map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm whitespace-nowrap transition-colors focus-visible:outline-teal-300 ${
              active
                ? "bg-white/12 font-semibold text-white"
                : "text-teal-100/80 hover:bg-white/8 hover:text-white"
            }`}
          >
            <Icon className={`size-4.5 ${active ? "text-teal-300" : ""}`} aria-hidden />
            {label}
            {href === "/alerts" && unread > 0 && (
              <span className="ml-auto min-w-5 rounded-full bg-red-600 px-1.5 py-0.5 text-center text-xs font-semibold text-white">
                {unread}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

/** Fixed sidebar on wide screens; a top bar with a menu button on phones. */
export function Sidebar({
  brand,
  unread,
  children,
}: {
  brand: ReactNode;
  unread: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  // remembering the page it was opened on closes the menu after any navigation
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;

  return (
    <aside className="sticky top-0 z-30 bg-teal-950 text-white md:flex md:h-screen md:w-64 md:shrink-0 md:flex-col md:overflow-y-auto print:hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-3 md:px-6 md:pt-6 md:pb-5">
        {brand}
        <button
          type="button"
          className="relative cursor-pointer rounded-lg p-2 text-teal-100 hover:bg-white/10 focus-visible:outline-teal-300 md:hidden"
          aria-expanded={open}
          aria-controls="app-menu"
          aria-label={
            open ? "Close menu" : unread > 0 ? `Open menu, ${unread} unread alerts` : "Open menu"
          }
          onClick={() => setOpenedOn(open ? null : pathname)}
        >
          {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          {!open && unread > 0 && (
            <span
              aria-hidden
              className="absolute top-1 right-1 size-2.5 rounded-full bg-red-500 ring-2 ring-teal-950"
            />
          )}
        </button>
      </div>
      <div
        id="app-menu"
        className={`${open ? "flex" : "hidden"} max-h-[calc(100dvh-4.5rem)] flex-col overflow-y-auto px-3 pb-4 md:flex md:max-h-none md:flex-1 md:overflow-visible`}
        onClick={(e) => {
          // also covers tapping the link for the page you are already on
          if ((e.target as HTMLElement).closest("a")) setOpenedOn(null);
        }}
      >
        {children}
      </div>
    </aside>
  );
}
