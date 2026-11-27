"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from "lucide-react";

import l from "./login.module.css";

const SLIDES = [
  { src: "/images/login/harmony-portrait.jpg", alt: "Portrait from Harmony Med Spa", title: <>Beauty, backed by <em>real care</em></>, text: "Every lead and patient, looked after from the first hello." },
  { src: "/images/login/harmony-lounge-logo-wall.jpg", alt: "The Harmony Med Spa lounge", title: <>Welcome to the <em>lounge</em></>, text: "2184 Gulf Gate Dr · Sarasota, FL" },
  { src: "/images/login/harmony-care-team.jpg", alt: "The Harmony Med Spa care team", title: <>One team, <em>one place</em></>, text: "Leads, campaigns and ads for the whole clinic." },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [slide, setSlide] = useState(0);

  // Slow photo rotation on the right panel; stays still for reduced motion.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => setSlide((i) => (i + 1) % SLIDES.length), 6500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error") === "inactive") {
      setError("This account is inactive. Contact an admin.");
    }
  }, []);

  async function handleSignIn() {
    setLoading(true);
    setError(null);

    try {
      const params = new URLSearchParams(window.location.search);
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          next: params.get("next"),
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        error?: string;
        redirectTo?: string;
      } | null;

      if (!response.ok) {
        setError(data?.error || "Sign-in failed. Try again.");
        return;
      }

      sessionStorage.setItem("harmony-call-details-prompt-pending", "1");
      router.replace(data?.redirectTo || "/dashboard");
      router.refresh();
      void fetch("/api/auth/audit-session", { method: "POST", keepalive: true }).catch(() => undefined);
    } catch {
      setError("The authentication service could not be reached. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className={l.shell}>
      <Image src="/images/login/harmony-waiting-room-login-wide-v2.webp" alt="" fill priority sizes="100vw" className={l.bg} />
      <div className={l.wash} aria-hidden="true" />

      <div className={l.container}>
        <section className={l.formSide} aria-label="Harmony Med Spa staff sign in">
          <h1 className={l.logo} role="img" aria-label="Harmony Med Spa" />

          <div className={l.formBody}>
            <div className={l.stagger}>
              <span className={l.eyebrow}>Patient growth dashboard</span>
              <h2 className={l.title}>Welcome <em>back</em></h2>
              <p className={l.lede}>Sign in to see today&apos;s leads, campaigns and ads.</p>
            </div>

            <form
              className={`${l.form} ${l.stagger}`}
              onSubmit={(event) => {
                event.preventDefault();
                void handleSignIn();
              }}
            >
              <div>
                <label htmlFor="login-email" className={l.label}>Email</label>
                <span className={l.field}>
                  <Mail className={l.fieldIcon} size={17} strokeWidth={1.8} aria-hidden="true" />
                  <input
                    id="login-email"
                    type="email"
                    value={email}
                    disabled={loading}
                    onChange={(event) => setEmail(event.target.value)}
                    className={l.input}
                    autoComplete="email"
                    aria-invalid={Boolean(error)}
                    placeholder="you@harmonymedspa.com"
                  />
                </span>
              </div>

              <div>
                <label htmlFor="login-password" className={l.label}>Password</label>
                <span className={l.field}>
                  <Lock className={l.fieldIcon} size={17} strokeWidth={1.8} aria-hidden="true" />
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    disabled={loading}
                    onChange={(event) => setPassword(event.target.value)}
                    onKeyUp={(event) => setCapsLock(event.getModifierState("CapsLock"))}
                    onKeyDown={(event) => setCapsLock(event.getModifierState("CapsLock"))}
                    onBlur={() => setCapsLock(false)}
                    aria-describedby={capsLock ? "login-caps" : undefined}
                    className={`${l.input} ${l.withToggle}`}
                    autoComplete="current-password"
                    aria-invalid={Boolean(error)}
                    placeholder="Enter your password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((isVisible) => !isVisible)}
                    disabled={loading}
                    className={l.toggle}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </span>
                {capsLock && (
                  <span id="login-caps" className={l.caps} role="status">
                    <AlertCircle size={13} aria-hidden="true" /> Caps Lock is on
                  </span>
                )}
              </div>

              {error && (
                <div className={l.error} role="alert">
                  <AlertCircle className="mt-0.5 shrink-0" size={16} aria-hidden="true" />
                  {error}
                </div>
              )}

              <button type="submit" disabled={loading || !email || !password} className={l.submit}>
                {loading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
                {loading ? "Signing in…" : <>Sign in <ArrowRight size={16} className={l.arrow} aria-hidden="true" /></>}
              </button>

              <p className={l.secure}><ShieldCheck size={14} aria-hidden="true" /> Secure staff access</p>
            </form>
          </div>

          <div className={l.foot}>
            <span>© Harmony Med Spa</span>
            <span>Sarasota, FL</span>
          </div>
        </section>

        <aside className={l.photoSide} aria-label="Harmony Med Spa photos">
          {SLIDES.map((item, index) => (
            <div key={item.src} className={`${l.slide} ${index === slide ? l.slideOn : ""}`} aria-hidden={index !== slide}>
              <Image src={item.src} alt={item.alt} fill priority={index === 0} sizes="(min-width: 960px) 560px, 100vw" />
            </div>
          ))}
          <div className={l.photoShade} aria-hidden="true" />
          <a href="https://www.harmonymedspafl.com" className={l.back}>Back to website <ArrowRight size={14} aria-hidden="true" /></a>
          <div className={l.caption}>
            <div key={slide} className={l.capAnim} aria-live="polite">
              <p className={l.capTitle}>{SLIDES[slide].title}</p>
              <p className={l.capText}>{SLIDES[slide].text}</p>
            </div>
            <div className={l.dots}>
              {SLIDES.map((item, index) => (
                <button
                  key={item.src}
                  type="button"
                  aria-label={`Show photo ${index + 1} of ${SLIDES.length}`}
                  aria-current={index === slide ? "true" : undefined}
                  onClick={() => setSlide(index)}
                />
              ))}
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
