"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Menu, Moon, PhoneCall, Sun } from "lucide-react";
import Sidebar from "./Sidebar";
import { usePathname } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/components/theme/ThemeProvider";
import sh from "./shell.module.css";

const CALLS_COUNT_KEY = "harmony-call-details-count";

interface DashboardLayoutProps {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  /** The page renders its own large heading (PageHero); the bar then shows a breadcrumb instead of a second h1. */
  titleInPage?: boolean;
}

export default function DashboardLayout({
  children,
  title,
  subtitle,
  actions,
  titleInPage = false,
}: DashboardLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [callPromptCount, setCallPromptCount] = useState(0);
  const { resolvedTheme, setTheme, mounted } = useTheme();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const pathname = usePathname();
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (isLoading || !user) return;
    const stored = Number(sessionStorage.getItem(CALLS_COUNT_KEY) ?? 0);
    if (stored > 0) setCallPromptCount(stored);
    const seenKey = `harmony-call-details-prompt-seen:${user.id}`;
    const pendingKey = "harmony-call-details-prompt-pending";
    const pending = sessionStorage.getItem(pendingKey) === "1";
    if (!pending && sessionStorage.getItem(seenKey) === "1") return;
    sessionStorage.removeItem(pendingKey);
    sessionStorage.setItem(seenKey, "1");
    // Only remind when calls since NEEDS_DETAILS_FROM are still waiting for details.
    void fetch("/api/calls?summary=needs-details", { cache: "no-store", credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() as Promise<{ needsDetails?: number }> : null))
      .then((body) => {
        const count = body?.needsDetails ?? 0;
        sessionStorage.setItem(CALLS_COUNT_KEY, String(count));
        setCallPromptCount(count);
      })
      .catch(() => undefined);
  }, [isLoading, user]);

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    const menuButton = menuButtonRef.current;
    document.body.style.overflow = "hidden";
    const drawer = drawerRef.current;
    const focusable = () =>
      Array.from(
        drawer?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])") ?? [],
      );
    focusable()[0]?.focus();
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || !drawer?.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !drawer?.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };
    // Widening past the drawer breakpoint swaps to the fixed sidebar, so release the scroll lock.
    const desktop = window.matchMedia("(min-width: 1280px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMobileOpen(false);
    };
    document.addEventListener("keydown", handleKeydown);
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeydown);
      desktop.removeEventListener("change", closeOnDesktop);
      menuButton?.focus();
    };
  }, [mobileOpen]);

  useEffect(() => setMobileOpen(false), [pathname]);

  return (
    <div
      className="flex min-h-dvh w-full min-w-0 max-w-full overflow-x-clip"
      style={{ backgroundColor: "var(--background)" }}
    >
      {/* Sidebar */}
      <Sidebar ref={drawerRef} mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />

      {/* Drawer backdrop */}
      {mobileOpen && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-[2px] xl:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Main content — offset by sidebar on xl+ */}
      <main
        className="min-h-dvh w-full min-w-0 max-w-full flex-1 overflow-x-clip xl:ml-[280px]"
        style={{ backgroundColor: "var(--background)" }}
      >
        <header className={`mobile-safe-top ${sh.top}`}>
          {/* Hamburger — shown while the sidebar is a drawer */}
          <button
            ref={menuButtonRef}
            className={`${sh.menu} xl:hidden`}
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            aria-expanded={mobileOpen}
            aria-controls="dashboard-navigation"
          >
            <Menu size={19} />
          </button>

          {titleInPage ? (
            <p className={sh.crumb}>Harmony CRM / <b>{title}</b></p>
          ) : (
            <div className="min-w-0 flex-1">
              <h1 className="break-words text-base font-semibold leading-5 md:text-lg md:leading-6" style={{ color: "var(--text-primary)" }}>{title}</h1>
              {subtitle && <p className="mt-0.5 line-clamp-2 text-xs leading-4 md:text-sm md:leading-5" style={{ color: "var(--text-muted)" }}>{subtitle}</p>}
            </div>
          )}

          <div className={sh.topActions}>
            {actions && <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
            {callPromptCount > 0 && (
              <Link
                href="/leads?view=calls&needs=1"
                className={sh.callsChip}
                aria-label={`${callPromptCount} ${callPromptCount === 1 ? "call needs" : "calls need"} details. Review call leads.`}
              >
                <PhoneCall size={14} aria-hidden="true" />
                {callPromptCount}<span className={sh.callsText}>&nbsp;{callPromptCount === 1 ? "call needs" : "calls need"} details</span>
              </Link>
            )}
            <button
              type="button"
              className={sh.iconBtn}
              onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
              aria-label={mounted && resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              title="Switch theme"
            >
              {mounted && resolvedTheme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </header>

        <div className="w-full min-w-0 max-w-full overflow-x-hidden px-4 py-5 max-[340px]:px-3 md:px-6 md:py-6 lg:px-8">
          {children}
        </div>
      </main>
    </div>
  );
}
