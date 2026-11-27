"use client";

import Image from "next/image";
import Link from "next/link";
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import { Loader2, Search } from "lucide-react";
import { useCountUp } from "@/lib/hooks/useCountUp";
import k from "./kit.module.css";

/** Shared design kit: the dashboard-wide building blocks taken from /campaigns. */

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");
type Accent = { accent?: string };
const accentStyle = (accent?: string, index?: number, style?: CSSProperties) =>
  ({ ...(accent ? { "--accent": accent } : {}), ...(index !== undefined ? { "--i": index } : {}), ...style }) as CSSProperties;

export const kit = k;

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx(k.eyebrow, className)}>{children}</span>;
}

/**
 * Page hero: eyebrow, serif title (wrap the accent word in <em>), one line of context, actions,
 * and an optional aside (for example a "live now" card) or a faded clinic photo.
 */
export function PageHero({
  id, eyebrow, title, text, actions, aside, photo, compact = false, className,
}: {
  id: string; eyebrow?: ReactNode; title: ReactNode; text?: ReactNode; actions?: ReactNode; aside?: ReactNode;
  photo?: { src: string; alt?: string }; compact?: boolean; className?: string;
}) {
  return (
    <section className={cx(k.hero, compact && k.heroCompact, k.reveal, className)} aria-labelledby={id}>
      {photo ? (
        <span className={k.heroPhoto} aria-hidden="true">
          <Image src={photo.src} alt={photo.alt ?? ""} fill sizes="(min-width: 768px) 46vw, 0px" priority />
        </span>
      ) : null}
      <div className={cx(k.heroGrid, Boolean(aside) && k.heroGridAside)}>
        <div className="min-w-0">
          {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
          <h1 id={id} className={cx(k.display, k.heroTitle)}>{title}</h1>
          {text ? <p className={k.heroText}>{text}</p> : null}
          {actions ? <div className={k.heroActions}>{actions}</div> : null}
        </div>
        {aside}
      </div>
    </section>
  );
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
const VARIANT: Record<ButtonVariant, string> = { primary: k.btnPrimary, secondary: k.btnSecondary, ghost: k.btnGhost, danger: k.btnDanger };

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: "md" | "sm"; loading?: boolean; icon?: ReactNode };

export function Button({ variant = "secondary", size = "md", loading = false, icon, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <button type={type} className={cx(k.btn, VARIANT[variant], size === "sm" && k.btnSm, className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
      {loading ? <Loader2 size={15} className={k.spin} aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

export function ButtonLink({ href, variant = "secondary", size = "md", icon, className, children }: { href: string; variant?: ButtonVariant; size?: "md" | "sm"; icon?: ReactNode; className?: string; children: ReactNode }) {
  return <Link href={href} prefetch className={cx(k.btn, VARIANT[variant], size === "sm" && k.btnSm, className)}>{icon}{children}</Link>;
}

/** Plain surface card. `accent` adds the hairline; pass `href` to make the whole card a link. */
export function Card({
  children, className, padded = true, accent, index, href, ariaLabel, style,
}: { children: ReactNode; className?: string; padded?: boolean; index?: number; href?: string; ariaLabel?: string; style?: CSSProperties } & Accent) {
  const classes = cx(k.card, padded && k.cardPad, accent && k.accentCard, href && k.interactive, index !== undefined && k.reveal, className);
  const css = accentStyle(accent, index, style);
  if (href) return <Link href={href} prefetch className={cx(classes, "block")} style={css} aria-label={ariaLabel}>{children}</Link>;
  return <div className={classes} style={css}>{children}</div>;
}

export function CardHeader({ title, subtitle, action, id }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className={k.cardHead}>
      <div className="min-w-0"><h2 id={id} className={k.cardTitle}>{title}</h2>{subtitle ? <p className={k.cardSub}>{subtitle}</p> : null}</div>
      {action}
    </div>
  );
}

/** KPI tile with an icon chip, counted-up value and an accent baseline. */
export function StatCard({
  label, value, format, hint, icon, accent, index, trend,
}: {
  label: string; value: number; format?: (n: number) => string; hint?: ReactNode; icon?: ReactNode; index?: number;
  trend?: { direction: "up" | "down"; text: string; good?: boolean };
} & Accent) {
  const counted = useCountUp(value);
  const shown = format ? format(counted) : Math.round(counted).toLocaleString("en-US");
  const good = trend ? (trend.good ?? trend.direction === "up") : false;
  return (
    <div className={cx(k.card, k.stat, index !== undefined && k.reveal)} style={accentStyle(accent, index)}>
      <div className={k.statTop}><span className={k.statLabel}>{label}</span>{icon ? <span className={k.iconChip} aria-hidden="true">{icon}</span> : null}</div>
      <p className={k.statValue}>{shown}</p>
      {trend || hint ? (
        <p className={k.statHint}>
          {trend ? <span className={good ? k.trendUp : k.trendDown}>{trend.direction === "up" ? "▲" : "▼"} {trend.text}</span> : null}
          {hint ? <span>{hint}</span> : null}
        </p>
      ) : null}
    </div>
  );
}

export function SearchField({ label, value, onChange, placeholder, className }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; className?: string }) {
  return (
    <label className={cx(k.search, className)}>
      <Search size={16} aria-hidden="true" />
      <input type="search" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? label} />
    </label>
  );
}

/** Pill-style single choice (filters, views). Uses aria-pressed buttons so screen readers hear the state. */
export function SegmentedControl<T extends string>({
  label, options, value, onChange, className,
}: { label: string; options: Array<{ value: T; label: ReactNode; count?: number }>; value: T; onChange: (value: T) => void; className?: string }) {
  return (
    <div className={cx(k.segmented, className)} role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={value === option.value} className={cx(k.segment, value === option.value && k.segmentActive)} onClick={() => onChange(option.value)}>
          {option.label}{option.count !== undefined ? <span className={k.count}>{option.count.toLocaleString("en-US")}</span> : null}
        </button>
      ))}
    </div>
  );
}

export type PillTone = "success" | "warning" | "danger" | "info" | "neutral" | "gold";
const TONE: Record<PillTone, string> = { success: k.pillSuccess, warning: k.pillWarning, danger: k.pillDanger, info: k.pillInfo, neutral: k.pillNeutral, gold: k.pillGold };

/** Status label: always text plus colour (never colour alone). `live` adds the pulsing dot. */
export function StatusPill({ tone = "neutral", live = false, dot = true, children }: { tone?: PillTone; live?: boolean; dot?: boolean; children: ReactNode }) {
  return <span className={cx(k.pill, TONE[tone])}>{dot ? <span className={cx(k.dot, live && k.dotLive)} aria-hidden="true" /> : null}{children}</span>;
}

export function ProgressRing({ percent, label, size = 78, stroke = 6, accent }: { percent: number; label: string; size?: number; stroke?: number } & Accent) {
  const r = (size - stroke) / 2;
  const length = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, percent));
  return (
    <div className={k.ring} style={accentStyle(accent, undefined, { width: size, height: size })} role="img" aria-label={`${clamped}% ${label}`}>
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className={k.ringTrack} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className={k.ringValue} strokeDasharray={length} strokeDashoffset={length * (1 - clamped / 100)} />
      </svg>
      <span className={k.ringText}><b>{clamped}%</b><span>{label}</span></span>
    </div>
  );
}

/** Warm bronze band for one featured or live item per page. Never for data tables. */
export function FeatureBand({ children, className, index, labelledBy }: { children: ReactNode; className?: string; index?: number; labelledBy?: string }) {
  return <section className={cx(k.band, index !== undefined && k.reveal, className)} style={accentStyle(undefined, index)} aria-labelledby={labelledBy}>{children}</section>;
}

export function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: ReactNode; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className={k.empty}>
      <span className={k.emptyIcon} aria-hidden="true">{icon}</span>
      <p className={cx(k.display, k.emptyTitle)}>{title}</p>
      {text ? <p className={k.emptyText}>{text}</p> : null}
      {action}
    </div>
  );
}

/** Wraps children in the one-time entrance animation; `index` staggers siblings. */
export function Reveal({ children, index = 0, className }: { children: ReactNode; index?: number; className?: string }) {
  return <div className={cx(k.reveal, className)} style={{ "--i": index } as CSSProperties}>{children}</div>;
}
