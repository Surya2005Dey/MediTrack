import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { LogOut } from "lucide-react";
import { logout } from "@/app/(auth)/actions";
import { Logo } from "@/components/logo";
import { Nav, Sidebar } from "@/components/nav";
import { notifications } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const unread = await db().$count(
    notifications,
    and(eq(notifications.pharmacyId, user.pharmacyId), eq(notifications.read, false)),
  );

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <Sidebar
        unread={unread}
        brand={
          <div className="min-w-0">
            <Logo light />
            <p className="mt-1 truncate text-xs text-teal-200/70">{user.pharmacy.name}</p>
          </div>
        }
      >
        <Nav isOwner={user.role === "owner"} unread={unread} />
        <div className="mt-4 space-y-1 border-t border-white/10 pt-4 md:mt-auto">
          <Link
            href="/account"
            className="flex min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-white/8 focus-visible:outline-teal-300"
          >
            <span
              aria-hidden
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-teal-800 text-sm font-semibold uppercase"
            >
              {user.name.trim().charAt(0)}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{user.name}</span>
              <span className="block text-xs text-teal-200/70 capitalize">{user.role}</span>
            </span>
          </Link>
          <form action={logout}>
            <button className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm text-teal-200/80 hover:bg-white/10 hover:text-white focus-visible:outline-teal-300">
              <LogOut className="size-4" aria-hidden />
              Sign out
            </button>
          </form>
        </div>
      </Sidebar>
      <main className="min-w-0 flex-1 p-4 md:p-8">
        <div className="mx-auto w-full max-w-7xl">
          {user.pharmacy.isDemo && (
            <p className="notice notice-warn mb-5 print:hidden">
              Demo workspace with sample data. Changes you make here are only for trying things out.
            </p>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
