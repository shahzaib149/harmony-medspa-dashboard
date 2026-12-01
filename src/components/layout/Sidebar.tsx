"use client";


import { defaultAnalyticsRange } from "@/lib/google/analytics-range";
import { websiteAnalyticsCacheKey, websiteAnalyticsUrl } from "@/lib/google/website-analytics-url";
import { Skeleton } from "@/components/ui/Skeleton";
import { forwardRef, useMemo, type CSSProperties } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  HeartHandshake,
  ChartNoAxesCombined,
  LayoutDashboard,
  BookOpenText,
  ChevronRight,
  LogOut,
  Megaphone,
  Settings,
  ScrollText,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { formatRole } from "@/lib/auth/permissions";
import { DASHBOARD_REFRESH_EVENT } from "@/lib/dashboard-refresh";
import sh from "./shell.module.css";
import {
  DATA_CACHE_KEYS,
  preloadDashboardData,
} from "@/lib/dashboard-data-cache";

type NavItem = { href: string; label: string; icon: typeof LayoutDashboard; adminOnly?: boolean };

const navGroups: Array<{ label: string; items: NavItem[] }> = [
  { label: "Grow", items: [
    { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
    { href: "/google-ads-analytics", label: "Google Ads", icon: TrendingUp },
    { href: "/website-analytics", label: "Website Analytics", icon: ChartNoAxesCombined },
    { href: "/aeo", label: "AI Search", icon: Sparkles },
  ] },
  { label: "Patients", items: [
    { href: "/leads", label: "Leads", icon: Users },
    { href: "/dashboard/dormant-patients", label: "Dormant Patients", icon: HeartHandshake },
    { href: "/campaigns", label: "Campaigns", icon: Megaphone },
  ] },
  { label: "Content", items: [{ href: "/blogs", label: "Blogs", icon: BookOpenText }] },
  { label: "Admin", items: [
    { href: "/audit-log", label: "Audit Log", icon: ScrollText, adminOnly: true },
    { href: "/settings", label: "Settings", icon: Settings },
  ] },
  // Google Business — hidden until GBP API access is granted. See docs/google-business-profile.md
];

function initials(name: string) {
  const parts = name.replace(/@.*/, "").split(/[s._-]+/).filter(Boolean);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? "").slice(0, 2)).toUpperCase();
}

interface SidebarProps {
  mobileOpen?: boolean;
  onClose?: () => void;
}

const Sidebar = forwardRef<HTMLElement, SidebarProps>(function Sidebar(
  { mobileOpen = false, onClose = () => {} },
  ref,
) {
  const pathname = usePathname();
  const router = useRouter();
  const { profile, role, isLoading, signOut } = useAuth();
  // Never assert an identity we have not verified. Until the server-verified
  // profile loads we show a neutral loading label — never "Signed in".
  const displayName = profile?.full_name || profile?.email || (isLoading ? "" : "Not signed in");

  const visibleGroups = useMemo(
    () => navGroups
      .map((group) => ({ ...group, items: group.items.filter((item) => !item.adminOnly || role === "admin") }))
      .filter((group) => group.items.length > 0),
    [role],
  );

  function handleNavigation(href: string) {
    onClose();
    const isCurrentPage = pathname === href || pathname.startsWith(href + "/");
    if (isCurrentPage) {
      window.dispatchEvent(new CustomEvent(DASHBOARD_REFRESH_EVENT));
      router.refresh();
    }
  }

  function warmPage(href: string) {
    if (href === "/dashboard")
      void preloadDashboardData(
        DATA_CACHE_KEYS.overview,
        "/api/overview?range=30d",
      );
    if (href === "/leads")
      void preloadDashboardData(
        DATA_CACHE_KEYS.leads,
        "/api/airtable/leads?status=all",
      );
    if (href === "/nurture")
      void preloadDashboardData(
        DATA_CACHE_KEYS.nurture,
        "/api/airtable/nurture",
      );
    if (href === "/message-logs")
      void preloadDashboardData(
        DATA_CACHE_KEYS.messageLogs,
        "/api/airtable/message-logs?channel=All&status=All&dateRange=all&search=",
      );
    if (href === "/website-analytics") {
      const range = defaultAnalyticsRange();
      if (range.ok) {
        void preloadDashboardData(
          websiteAnalyticsCacheKey(range.range.from, range.range.to),
          websiteAnalyticsUrl(range.range.from, range.range.to),
        );
      }
    }
    if (href === "/settings" && role === "admin")
      void preloadDashboardData(DATA_CACHE_KEYS.staff, "/api/auth/users");
  }

  return (
    <aside
      ref={ref}
      id="dashboard-navigation"
      role={mobileOpen ? "dialog" : undefined}
      aria-modal={mobileOpen ? true : undefined}
      aria-label="Dashboard navigation"
      className={[
        // Phone/tablet: full-height drawer. Desktop: floating panel sized to its content.
        "fixed left-0 top-0 z-50 flex h-dvh w-[min(84vw,320px)] flex-col xl:left-4 xl:top-4 xl:h-[calc(100dvh-2rem)] xl:w-[248px]",
        // Closed drawer is invisible as well as off-screen so Tab can't reach its links.
        // Visibility flips instantly on open (so focus can land) and after the slide on close.
        mobileOpen
          ? "visible translate-x-0 [transition:transform_300ms_ease-in-out,visibility_0s]"
          : "invisible -translate-x-full [transition:transform_300ms_ease-in-out,visibility_0s_300ms]",
        "xl:visible xl:translate-x-0",
        sh.side,
      ].join(" ")}
    >
      <div className={`mobile-safe-top ${sh.brand}`}>
        <Link href="/dashboard" prefetch onClick={() => handleNavigation("/dashboard")} aria-label="Harmony Med Spa — go to Overview">
          <span role="img" aria-label="Harmony Med Spa" className={sh.logo} />
        </Link>
        <span className={sh.ornament} aria-hidden="true"><b /><i /><b /></span>
        <button type="button" className={`${sh.close} xl:hidden`} onClick={onClose} aria-label="Close menu">
          <X size={18} />
        </button>
      </div>

      <nav className={sh.nav} aria-label="Main">
        {visibleGroups.map((group, groupIndex) => (
          <div key={group.label} className={sh.group} role="group" aria-labelledby={`nav-${group.label}`}>
            <p id={`nav-${group.label}`} className={`${sh.groupLabel} ${sh.cascade}`} style={{ "--i": groupIndex * 4 } as CSSProperties}>{group.label}</p>
            {group.items.map(({ href, label, icon: Icon }, itemIndex) => {
              const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"));
              return (
                <Link
                  key={href}
                  href={href}
                  prefetch
                  aria-current={active ? "page" : undefined}
                  onMouseEnter={() => warmPage(href)}
                  onFocus={() => warmPage(href)}
                  onClick={() => handleNavigation(href)}
                  className={`${sh.item} ${sh.cascade} ${active ? sh.active : ""}`}
                  style={{ "--i": groupIndex * 4 + itemIndex + 1 } as CSSProperties}
                >
                  <span className={sh.icon} aria-hidden="true"><Icon size={17} /></span>
                  <span>{label}</span>
                  <ChevronRight size={14} className={sh.chev} aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className={`mobile-safe-bottom ${sh.footer}`}>
        <div className={sh.user}>
          <span className={sh.avatar} aria-hidden="true" style={profile?.avatar_url ? { overflow: "hidden", padding: 0 } : undefined}>
            {profile?.avatar_url
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={profile.avatar_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", borderRadius: "inherit" }} />
              : displayName ? initials(displayName) : ""}
          </span>
          <div className="min-w-0 flex-1">
            <p className={sh.userName}>{displayName || <Skeleton className="h-3.5 w-28 rounded-full" />}</p>
            {role ? <span className={sh.role}>{formatRole(role)}</span> : null}
          </div>
          <button
            type="button"
            className={sh.signOut}
            onClick={() => { onClose(); void signOut(); }}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </aside>
  );
});

export default Sidebar;
