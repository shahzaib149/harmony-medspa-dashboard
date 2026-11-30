"use client";


import { LoadingRegion, Skeleton, SkeletonRows } from "@/components/ui/Skeleton";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
  Camera,
  Upload,
  Sun,
  Moon,
  Monitor,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import type { Profile, Role } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/client";
import {
  DATA_CACHE_KEYS,
  setCachedData,
  useDashboardCachedData,
} from "@/lib/dashboard-data-cache";
import PersonAvatar from "@/components/ui/PersonAvatar";
import { DestructiveConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useTheme } from "@/components/theme/ThemeProvider";
import { announceProfileUpdate } from "@/lib/team/profile-events";
import st from "./settings.module.css";

type SettingsTab = "account" | "staff";

const QUICK_THEMES = [
  { value: "light" as const, label: "Light", Icon: Sun },
  { value: "dark" as const, label: "Dark", Icon: Moon },
  { value: "system" as const, label: "Match my computer", Icon: Monitor },
];

/** "Today", "Yesterday", or a short date. */
function relativeDay(date: Date) {
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(new Date()) - startOf(date)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}

/** Crops the photo to a centred square and shrinks it to 320px before upload. */
async function squarePhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 320;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot prepare the photo.");
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 320, 320);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.85));
  if (blob && blob.type === "image/webp") return blob;
  const jpeg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
  if (!jpeg) throw new Error("The photo could not be prepared.");
  return jpeg;
}

const GOLD = "var(--brand-primary)";
const PANEL = "var(--surface-2)";
const CARD = "var(--surface-1)";
const TEXT = "var(--text-primary)";
const MUTED = "var(--text-muted)";
const DIM = "var(--text-muted)";
const BORDER = "var(--border-subtle)";
const TEAL = "var(--success-text)";
const RED = "var(--danger-text)";

type DrawerMode = "create" | "edit";
type StaffForm = {
  id?: string;
  full_name: string;
  email: string;
  role: Role;
  is_active: boolean;
  password: string;
  confirmPassword: string;
};

const emptyForm: StaffForm = {
  full_name: "",
  email: "",
  role: "viewer",
  is_active: true,
  password: "",
  confirmPassword: "",
};


function dateLabel(v: string | null) {
  if (!v) return "Never";
  const d = new Date(v);
  return isNaN(d.getTime())
    ? v
    : d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      });
}

function roleLabel(role: string) {
  return role.charAt(0).toUpperCase() + role.slice(1);
}



/* ── Role select (dropdown) ── */

/* ── Active toggle ── */
function Toggle({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative h-5 w-10 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50"
      style={{ backgroundColor: checked ? TEAL : "var(--surface-2)" }}
      aria-pressed={checked}
    >
      <span
        className="absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform"
        style={{ left: checked ? 22 : 2 }}
      />
    </button>
  );
}

/* ── Drawer form field ── */
function Field({
  label,
  value,
  type = "text",
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  type?: string;
  disabled?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block">
      <span
        className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.09em]"
        style={{ color: DIM }}
      >
        {label}
      </span>
      <input
        type={type}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 w-full rounded-xl border px-3 text-sm outline-none disabled:opacity-50"
        style={{ backgroundColor: PANEL, borderColor: BORDER, color: TEXT }}
      />
    </label>
  );
}

/* ══════════════════════ STAFF DRAWER ══════════════════════ */
function StaffDrawer({
  mode,
  form,
  saving,
  deleting,
  error,
  isSelf,
  onChange,
  onClose,
  onSave,
  onDelete,
}: {
  mode: DrawerMode;
  form: StaffForm;
  saving: boolean;
  error: string | null;
  deleting: boolean;
  isSelf: boolean;
  onChange: (p: Partial<StaffForm>) => void;
  onClose: () => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[70]">
      <button
        className="absolute inset-0 bg-black/55"
        onClick={onClose}
        aria-label="Close"
      />
      <aside
        className="absolute right-0 top-0 flex h-full w-full max-w-[460px] flex-col border-l"
        style={{
          backgroundColor: "var(--background)",
          borderColor: BORDER,
          boxShadow: "-24px 0 80px rgba(0,0,0,0.5)",
        }}
      >
        <div
          className="flex items-start justify-between gap-4 border-b p-5 flex-shrink-0"
          style={{ borderColor: BORDER }}
        >
          <div>
            <p
              className="text-[10px] font-bold uppercase tracking-[0.1em] mb-1"
              style={{ color: GOLD }}
            >
              {mode === "create" ? "Add Staff Member" : "Edit Staff Member"}
            </p>
            <h2 className="text-lg font-extrabold" style={{ color: TEXT }}>
              {mode === "create"
                ? "Create dashboard access"
                : form.full_name || form.email}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl border p-2"
            style={{ borderColor: BORDER, color: MUTED, backgroundColor: CARD }}
          >
            <X size={15} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <Field
            label="Full Name"
            value={form.full_name}
            onChange={(v) => onChange({ full_name: v })}
          />
          <Field
            label="Email"
            value={form.email}
            type="email"
            disabled={mode === "edit"}
            onChange={(v) => onChange({ email: v })}
          />

          <label className="block">
            <span
              className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.09em]"
              style={{ color: DIM }}
            >
              Role
            </span>
            <select
              value={form.role}
              disabled={isSelf}
              onChange={(e) => onChange({ role: e.target.value as Role })}
              className="h-11 w-full rounded-xl border px-3 text-sm outline-none disabled:opacity-50"
              style={{
                backgroundColor: PANEL,
                borderColor: BORDER,
                color: TEXT,
              }}
            >
              <option value="admin">Admin — full access</option>
              <option value="editor">
                Editor — can update leads and content
              </option>
              <option value="viewer">Viewer — read only</option>
            </select>
          </label>

          {mode === "edit" && (
            <div
              className="flex items-center justify-between rounded-xl border p-4"
              style={{ backgroundColor: PANEL, borderColor: BORDER }}
            >
              <div>
                <p className="text-sm font-bold mb-0.5" style={{ color: TEXT }}>
                  Active account
                </p>
                <p className="text-xs" style={{ color: MUTED }}>
                  Inactive staff cannot log in.
                </p>
              </div>
              <Toggle
                checked={form.is_active}
                disabled={isSelf}
                onChange={(v) => onChange({ is_active: v })}
              />
            </div>
          )}

          <div
            className="rounded-xl border p-4"
            style={{ backgroundColor: PANEL, borderColor: BORDER }}
          >
            <p
              className="text-[10px] font-bold uppercase tracking-[0.09em] mb-3"
              style={{ color: GOLD }}
            >
              {mode === "create" ? "Set Password" : "Reset Password"}
            </p>
            <div className="space-y-3">
              <Field
                label={mode === "create" ? "Password" : "New Password"}
                type="password"
                value={form.password}
                onChange={(v) => onChange({ password: v })}
              />
              <Field
                label="Confirm Password"
                type="password"
                value={form.confirmPassword}
                onChange={(v) => onChange({ confirmPassword: v })}
              />
            </div>
          </div>

          {error && (
            <div
              className="flex items-start gap-2 rounded-xl border p-3 text-sm"
              style={{
                color: RED,
                backgroundColor: "rgba(248,113,113,0.08)",
                borderColor: "rgba(248,113,113,0.25)",
              }}
            >
              <AlertCircle size={15} className="flex-shrink-0 mt-0.5" /> {error}
            </div>
          )}

          {mode === "edit" && !isSelf && (
            <button
              type="button"
              onClick={onDelete}
              disabled={deleting || saving}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border text-sm font-bold outline-none transition hover:brightness-110 active:translate-y-px disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-red-300/30"
              style={{
                color: RED,
                backgroundColor: "rgba(248,113,113,0.08)",
                borderColor: "rgba(248,113,113,0.24)",
              }}
            >
              {deleting ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Trash2 size={15} />
              )}
              {deleting ? "Deleting..." : "Delete User"}
            </button>
          )}
        </div>

        <div
          className="border-t p-5 flex-shrink-0"
          style={{ borderColor: BORDER }}
        >
          <button
            onClick={onSave}
            disabled={saving || deleting}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold disabled:opacity-60"
            style={{ backgroundColor: GOLD, color: "var(--background)" }}
          >
            {saving ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Save size={15} />
            )}
            {saving
              ? "Saving…"
              : mode === "create"
                ? "Add Staff Member"
                : "Save Changes"}
          </button>
        </div>
      </aside>
    </div>
  );
}

/* ══════════════════════════ MAIN ══════════════════════════ */
export default function SettingsClient() {
  const { role, user, profile, isLoading } = useAuth();
  const supabase = useMemo(() => createClient(), []);
  const cachedStaff = useDashboardCachedData<{ users?: Profile[] }>(
    DATA_CACHE_KEYS.staff,
  );
  const hadCachedStaffOnMount = useRef(Boolean(cachedStaff));

  /* Staff state (admin only) */
  const [staff, setStaff] = useState<Profile[]>(() => cachedStaff?.users ?? []);
  const [loading, setLoading] = useState(() => !cachedStaff);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drawerMode, setDrawerMode] = useState<DrawerMode | null>(null);
  const [form, setForm] = useState<StaffForm>(emptyForm);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<SettingsTab>(() =>
    typeof window !== "undefined" && window.location.hash === "#staff" ? "staff" : "account",
  );
  const [removing, setRemoving] = useState<Profile | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const { theme, setTheme, mounted: themeMounted } = useTheme();
  const [now] = useState(() => Date.now());

  function selectTab(next: SettingsTab) {
    setTab(next);
    window.history.replaceState(null, "", next === "staff" ? "#staff" : window.location.pathname + window.location.search);
  }

  async function uploadPhoto(file: File) {
    setPhotoError(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setPhotoError("Use a JPG, PNG or WebP photo.");
      return;
    }
    setPhotoBusy(true);
    try {
      const body = new FormData();
      body.append("photo", await squarePhoto(file), "photo");
      const res = await fetch("/api/auth/profile/photo", { method: "POST", body });
      const data = (await res.json().catch(() => ({}))) as { avatar_url?: string; error?: string };
      if (!res.ok || !data.avatar_url) throw new Error(data.error ?? "The photo could not be saved.");
      announceProfileUpdate({ avatar_url: data.avatar_url });
      setStaff((cur) => cur.map((s) => (s.id === user?.id ? { ...s, avatar_url: data.avatar_url } : s)));
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : "The photo could not be saved.");
    } finally {
      setPhotoBusy(false);
    }
  }

  async function removePhoto() {
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const res = await fetch("/api/auth/profile/photo", { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "The photo could not be removed.");
      announceProfileUpdate({ avatar_url: null });
      setStaff((cur) => cur.map((s) => (s.id === user?.id ? { ...s, avatar_url: null } : s)));
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : "The photo could not be removed.");
    } finally {
      setPhotoBusy(false);
    }
  }

  /* Profile edit state */
  const [nameEdit, setNameEdit] = useState("");
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameSaved, setNameSaved] = useState(false);

  /* Password change state */
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!passwordModalOpen) return;
    const timer = window.setTimeout(() => passwordInputRef.current?.focus(), 0);
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !passwordSaving)
        setPasswordModalOpen(false);
    };
    document.addEventListener("keydown", close);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", close);
    };
  }, [passwordModalOpen, passwordSaving]);

  useEffect(() => {
    if (cachedStaff?.users) {
      setStaff(cachedStaff.users);
      setLoading(false);
    }
  }, [cachedStaff]);

  useEffect(() => {
    setNameEdit(profile?.full_name ?? "");
  }, [profile?.full_name]);

  const load = useCallback(
    async (showLoading = true) => {
      if (role !== "admin") {
        setLoading(false);
        return;
      }
      if (showLoading) setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/auth/users", { cache: "no-store" });
        const data = (await res.json()) as {
          users?: Profile[];
          error?: string;
        };
        if (!res.ok || data.error)
          throw new Error(data.error ?? "Could not load staff");
        setStaff(data.users ?? []);
        setCachedData(DATA_CACHE_KEYS.staff, data);
      } catch (e) {
        setError(String(e));
      } finally {
        setLoading(false);
      }
    },
    [role],
  );

  useEffect(() => {
    void load(!hadCachedStaffOnMount.current);
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter((s) =>
      [s.full_name, s.email, s.role].some((v) =>
        (v ?? "").toLowerCase().includes(q),
      ),
    );
  }, [query, staff]);

  function openCreate() {
    setForm(emptyForm);
    setDrawerMode("create");
    setError(null);
  }
  function openEdit(p: Profile) {
    setForm({
      id: p.id,
      full_name: p.full_name ?? "",
      email: p.email ?? "",
      role: p.role,
      is_active: p.is_active,
      password: "",
      confirmPassword: "",
    });
    setDrawerMode("edit");
    setError(null);
  }

  async function saveStaff() {
    setSaving(true);
    setError(null);
    try {
      if (drawerMode === "create" && form.password.length < 8)
        throw new Error("Password must be at least 8 characters");
      if (form.password || form.confirmPassword) {
        if (form.password.length < 8)
          throw new Error("Password must be at least 8 characters");
        if (form.password !== form.confirmPassword)
          throw new Error("Passwords do not match");
      }
      const payload =
        drawerMode === "create"
          ? {
              email: form.email,
              password: form.password,
              full_name: form.full_name,
              role: form.role,
            }
          : {
              id: form.id,
              full_name: form.full_name,
              role: form.role,
              is_active: form.is_active,
              password: form.password || undefined,
            };

      const res = await fetch("/api/auth/users", {
        method: drawerMode === "create" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { user?: Profile; error?: string };
      if (!res.ok || data.error || !data.user)
        throw new Error(data.error ?? "Could not save");
      setStaff((cur) =>
        drawerMode === "create"
          ? [data.user!, ...cur]
          : cur.map((s) => (s.id === data.user!.id ? data.user! : s)),
      );
      setDrawerMode(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function deleteStaffMember(id?: string) {
    if (!id || id === user?.id) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok || data.error)
        throw new Error(data.error ?? "Could not delete user");
      setStaff((cur) => cur.filter((s) => s.id !== id));
      setDrawerMode((cur) => (form.id === id ? null : cur));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDeleting(false);
    }
  }

  async function quickUpdate(
    p: Profile,
    patch: Partial<Pick<Profile, "role" | "is_active">>,
  ) {
    if (p.id === user?.id && (patch.role || patch.is_active === false)) return;
    const res = await fetch("/api/auth/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: p.id, ...patch }),
    });
    const data = (await res.json()) as { user?: Profile; error?: string };
    if (!res.ok || !data.user) {
      setError(data.error ?? "Could not update");
      return;
    }
    setStaff((cur) =>
      cur.map((s) => (s.id === data.user!.id ? data.user! : s)),
    );
  }

  async function saveName() {
    if (!nameEdit.trim() || nameEdit.trim() === profile?.full_name) return;
    setNameSaving(true);
    setNameError(null);
    setNameSaved(false);
    try {
      const res = await fetch("/api/auth/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: nameEdit.trim() }),
      });
      const data = (await res.json().catch(() => ({}))) as { profile?: Profile; error?: string };
      if (!res.ok || !data.profile)
        throw new Error(data.error ?? "Your name could not be saved.");
      announceProfileUpdate({ full_name: data.profile.full_name });
      setStaff((cur) => cur.map((s) => (s.id === user?.id ? { ...s, full_name: data.profile!.full_name } : s)));
      setNameSaved(true);
      setTimeout(() => setNameSaved(false), 2500);
    } catch (e) {
      setNameError(e instanceof Error ? e.message : String(e));
    } finally {
      setNameSaving(false);
    }
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSaved(false);
    if (!currentPassword) {
      setPasswordError("Enter your current password.");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError(
        "New password must be different from your current password.",
      );
      return;
    }
    if (!user?.email) {
      setPasswordError("Your account email is unavailable.");
      return;
    }

    setPasswordSaving(true);
    try {
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });
      if (verifyError) throw new Error("Current password is incorrect.");
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updateError) throw updateError;
      await fetch("/api/audit-actions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "account_password_changed" }) }).catch(() => undefined);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setPasswordSaved(true);
      setPasswordModalOpen(false);
      window.setTimeout(() => setPasswordSaved(false), 3000);
    } catch (event) {
      setPasswordError(
        event instanceof Error ? event.message : "Could not change password.",
      );
    } finally {
      setPasswordSaving(false);
    }
  }

  if (isLoading)
    return (
      <LoadingRegion label="Loading settings" className="grid gap-4">{[0, 1, 2].map((item) => <div key={item} className="grid gap-3 rounded-2xl border p-6" style={{ backgroundColor: CARD, borderColor: BORDER }}><Skeleton className="h-4 w-40 rounded-full" /><Skeleton className="h-3 w-2/3 rounded-full" /><Skeleton className="h-11 w-full rounded-xl" /></div>)}</LoadingRegion>
    );

  const myRole = profile?.role ?? role ?? "viewer";
  const myName = profile?.full_name ?? "";
  const myEmail = user?.email ?? "";
  const myPhoto = profile?.avatar_url ?? null;
  const isAdmin = myRole === "admin";
  const activeTab: SettingsTab = isAdmin ? tab : "account";
  const memberSince = profile?.created_at ? new Date(profile.created_at) : null;
  const monthsWith = memberSince ? Math.max(0, Math.round((now - memberSince.getTime()) / (30.4 * 86_400_000))) : null;
  const lastSignIn = profile?.last_sign_in_at ? new Date(profile.last_sign_in_at) : null;
  const neverSignedIn = staff.filter((s) => !s.last_sign_in_at);
  const counts = {
    total: staff.length,
    active: staff.filter((s) => s.is_active).length,
    admins: staff.filter((s) => s.role === "admin").length,
  };
  const passwordChecks = [
    { label: "At least 8 characters", ok: newPassword.length >= 8 },
    { label: "Both new passwords match", ok: Boolean(newPassword) && newPassword === confirmNewPassword },
  ];

  return (
    <div className={st.page}>
      <header>
        <p className={st.eyebrow}>Admin</p>
        <h1 className={st.title}>Dashboard <em>settings</em></h1>
      </header>

      <nav className={st.tabs} aria-label="Settings sections">
        <button type="button" className={st.tab} aria-pressed={activeTab === "account"} onClick={() => selectTab("account")}>
          Your account
        </button>
        {isAdmin && (
          <button type="button" className={st.tab} aria-pressed={activeTab === "staff"} onClick={() => selectTab("staff")}>
            Staff &amp; access <small>{loading ? "" : counts.total}</small>
          </button>
        )}
        <div className={st.quickTheme} role="radiogroup" aria-label="Dashboard appearance">
          {QUICK_THEMES.map(({ value, label, Icon }) => {
            const checked = (themeMounted ? theme : "light") === value;
            return (
              <button key={value} type="button" role="radio" aria-checked={checked} aria-label={label} title={label} className={st.quickThemeButton} onClick={() => setTheme(value)}>
                <Icon size={18} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </nav>

      {activeTab === "account" ? (
        <div key="account" className={st.panel}>
          <div className={st.top}>
            <div className={st.me}>
              <button
                type="button"
                className={st.photoButton}
                onClick={() => photoInputRef.current?.click()}
                disabled={photoBusy}
                aria-label={myPhoto ? "Change your profile photo" : "Add a profile photo"}
              >
                <PersonAvatar name={myName || myEmail} src={myPhoto} size={84} />
                <span className={st.photoOverlay}>
                  {photoBusy ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
                  <small>{myPhoto ? "Change" : "Add photo"}</small>
                </span>
              </button>
              <div className={st.meText}>
                <b>{myName || "Your name"}</b>
                <span>{myEmail}</span>
                <span className={st.rolePill}>{roleLabel(myRole)}</span>
              </div>
            </div>
            <div className={st.fact}>
              <span className={st.kicker}>Last sign-in</span>
              <b className={st.big}>{lastSignIn ? relativeDay(lastSignIn) : "—"}</b>
              <span className={st.sub}>{lastSignIn ? lastSignIn.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "No sign-in recorded"}</span>
            </div>
            <div className={st.fact}>
              <span className={st.kicker}>Member since</span>
              <b className={st.big}>{memberSince ? memberSince.toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "—"}</b>
              <span className={st.sub}>
                {memberSince ? `${dateLabel(profile?.created_at ?? null)}${monthsWith ? ` · ${monthsWith} ${monthsWith === 1 ? "month" : "months"} with Harmony` : ""}` : ""}
              </span>
            </div>
          </div>

          <div className={st.grid}>
            <section className={st.section} aria-labelledby="profile-title">
              <p className={st.sectionKicker}>Profile</p>
              <h2 id="profile-title">How you appear to the team</h2>
              <p className={st.hint}>Your photo and name show next to everything you change: articles, leads, the audit log and the sidebar.</p>

              <div className={st.photoRow}>
                <PersonAvatar name={myName || myEmail} src={myPhoto} size={64} />
                <div>
                  <b>Profile photo</b>
                  <span>A square photo of your face works best. JPG, PNG or WebP.</span>
                  <div className={st.rowButtons}>
                    <button type="button" className={st.primary} disabled={photoBusy} onClick={() => photoInputRef.current?.click()}>
                      {photoBusy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} {myPhoto ? "Upload new photo" : "Upload photo"}
                    </button>
                    {myPhoto && (
                      <button type="button" className={st.ghost} disabled={photoBusy} onClick={() => void removePhoto()}>Remove</button>
                    )}
                  </div>
                </div>
              </div>
              {photoError && <p className={st.error} role="alert"><AlertCircle size={14} /> {photoError}</p>}
              <input ref={photoInputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void uploadPhoto(file); }} />

              <label className={st.field}>
                <span>Display name</span>
                <input value={nameEdit} onChange={(event) => { setNameEdit(event.target.value); setNameSaved(false); }} maxLength={80} />
              </label>
              <label className={st.field}>
                <span>Email</span>
                <input value={myEmail} disabled />
                <small>Your email is how you sign in, so it can’t be changed here.</small>
              </label>
              {nameError && <p className={st.error} role="alert"><AlertCircle size={14} /> {nameError}</p>}
              <div className={st.foot}>
                {nameSaved && <span className={st.saved}><Check size={14} /> Saved</span>}
                <button type="button" className={st.primary} disabled={nameSaving || !nameEdit.trim() || nameEdit.trim() === myName} onClick={() => void saveName()}>
                  {nameSaving ? <Loader2 size={14} className="animate-spin" /> : null} Save changes
                </button>
              </div>
            </section>

            <section className={st.section} aria-labelledby="security-title">
              <p className={st.sectionKicker}>Sign-in &amp; security</p>
              <h2 id="security-title">Keep your account safe</h2>
              <p className={st.hint}>Use a password you don’t use anywhere else.</p>
              <form onSubmit={(event) => void changePassword(event)}>
                <label className={st.field}>
                  <span>Current password</span>
                  <input ref={passwordInputRef} type={showPasswords ? "text" : "password"} autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
                </label>
                <div className={st.twoFields}>
                  <label className={st.field}>
                    <span>New password</span>
                    <input type={showPasswords ? "text" : "password"} autoComplete="new-password" placeholder="At least 8 characters" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
                  </label>
                  <label className={st.field}>
                    <span>Confirm new password</span>
                    <input type={showPasswords ? "text" : "password"} autoComplete="new-password" placeholder="Type it again" value={confirmNewPassword} onChange={(event) => setConfirmNewPassword(event.target.value)} />
                  </label>
                </div>
                <ul className={st.rules}>
                  {passwordChecks.map((check) => <li key={check.label} data-ok={check.ok || undefined}>{check.ok ? <Check size={12} /> : <span className={st.ring} />}{check.label}</li>)}
                  <li><button type="button" className={st.linkButton} onClick={() => setShowPasswords((v) => !v)}>{showPasswords ? <EyeOff size={13} /> : <Eye size={13} />} {showPasswords ? "Hide" : "Show"} passwords</button></li>
                </ul>
                {passwordError && <p className={st.error} role="alert"><AlertCircle size={14} /> {passwordError}</p>}
                <div className={st.foot}>
                  {passwordSaved && <span className={st.saved}><Check size={14} /> Password changed</span>}
                  <button type="submit" className={st.primary} disabled={passwordSaving}>
                    {passwordSaving ? <Loader2 size={14} className="animate-spin" /> : <LockKeyhole size={14} />} Change password
                  </button>
                </div>
              </form>
              <dl className={st.facts}>
                <div><dt>Access level</dt><dd>{roleLabel(myRole)}</dd></div>
                <div><dt>Account created</dt><dd>{dateLabel(profile?.created_at ?? null)}</dd></div>
                <div><dt>Last sign-in</dt><dd>{dateLabel(profile?.last_sign_in_at ?? null)}</dd></div>
              </dl>
            </section>

          </div>
        </div>
      ) : (
        <div key="staff" className={st.panel}>
          <div className={st.strip}>
            <div className={st.cell}><span className={st.kicker}>Staff</span><b className={st.big}>{loading ? "–" : counts.total}</b><span className={st.sub}>people with access</span></div>
            <div className={st.cell}><span className={st.kicker}>Active</span><b className={st.big}>{loading ? "–" : counts.active}</b><span className={st.sub}>can sign in now</span></div>
            <div className={st.cell}><span className={st.kicker}>Admins</span><b className={st.big}>{loading ? "–" : counts.admins}</b><span className={st.sub}>can manage staff</span></div>
            <div className={st.cell}><span className={st.kicker}>Never signed in</span><b className={st.big}>{loading ? "–" : neverSignedIn.length}</b><span className={st.sub}>{neverSignedIn.length ? neverSignedIn.map((s) => s.full_name || s.email).join(", ") : "everyone has signed in"}</span></div>
          </div>

          <div className={st.staffHead}>
            <div>
              <h2>Staff &amp; access</h2>
              <p>Who can sign in to the dashboard, and what they can change.</p>
            </div>
            <div className={st.staffTools}>
              <label className={st.search}>
                <Search size={15} aria-hidden="true" />
                <input aria-label="Search staff" placeholder="Search staff" value={query} onChange={(event) => setQuery(event.target.value)} />
              </label>
              <button type="button" className={st.iconButton} onClick={() => void load(true)} aria-label="Refresh staff list"><RefreshCw size={15} /></button>
              <button type="button" className={st.primary} onClick={openCreate}><Plus size={15} /> Add staff</button>
            </div>
          </div>
          <p className={st.legend}>
            <span><b>Admin</b> everything, including staff and settings</span>
            <span><b>Editor</b> leads, campaigns and blogs</span>
            <span><b>Viewer</b> read only</span>
          </p>
          {error && !drawerMode && <p className={st.error} role="alert"><AlertCircle size={14} /> {error}</p>}

          <div className={st.staffList} role="table" aria-label="Staff members">
            <div className={st.staffRowHead} role="row">
              <span role="columnheader" aria-label="Photo" />
              <span role="columnheader">Person</span>
              <span role="columnheader">Role</span>
              <span role="columnheader">Status</span>
              <span role="columnheader">Last sign-in</span>
              <span role="columnheader" aria-label="Actions" />
            </div>
            {loading ? (
              <SkeletonRows rows={4} />
            ) : filtered.length === 0 ? (
              <p className={st.emptyRow}>{query ? "Nobody matches that search." : "No staff yet."}</p>
            ) : (
              filtered.map((member) => {
                const self = member.id === user?.id;
                return (
                  <div key={member.id} className={st.staffRow} role="row">
                    <span role="cell"><PersonAvatar name={member.full_name || member.email} src={member.avatar_url} size={38} /></span>
                    <span role="cell" className={st.who}>
                      <b>{member.full_name || "Unnamed"}{self && <em>You</em>}</b>
                      <span>{member.email}</span>
                    </span>
                    <span role="cell">
                      <select
                        aria-label={`Role for ${member.full_name || member.email}`}
                        className={st.roleSelect}
                        value={member.role}
                        disabled={self}
                        onChange={(event) => void quickUpdate(member, { role: event.target.value as Role })}
                      >
                        <option value="admin">Admin</option>
                        <option value="editor">Editor</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    </span>
                    <span role="cell" className={st.status} data-active={member.is_active || undefined}>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={member.is_active}
                        aria-label={`${member.is_active ? "Turn off" : "Turn on"} access for ${member.full_name || member.email}`}
                        disabled={self}
                        className={st.switch}
                        onClick={() => void quickUpdate(member, { is_active: !member.is_active })}
                      />
                      {member.is_active ? "Active" : "Off"}
                    </span>
                    <span role="cell" className={st.last}>{member.last_sign_in_at ? relativeDay(new Date(member.last_sign_in_at)) : "Never signed in"}</span>
                    <span role="cell" className={st.rowActions}>
                      <button type="button" onClick={() => openEdit(member)}>Edit</button>
                      {!self && <button type="button" className={st.danger} onClick={() => setRemoving(member)}>Remove</button>}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {drawerMode && (
        <StaffDrawer
          mode={drawerMode}
          form={form}
          saving={saving}
          deleting={deleting}
          error={error}
          isSelf={form.id === user?.id}
          onChange={(p) => setForm((c) => ({ ...c, ...p }))}
          onClose={() => setDrawerMode(null)}
          onSave={saveStaff}
          onDelete={() => void deleteStaffMember(form.id)}
        />
      )}
      <DestructiveConfirmDialog
        open={Boolean(removing)}
        title={`Remove ${removing?.full_name || removing?.email || "this person"}?`}
        description="They will no longer be able to sign in to the dashboard. This cannot be undone."
        confirmLabel="Remove"
        loading={deleting}
        loadingLabel="Removing…"
        onCancel={() => setRemoving(null)}
        onConfirm={() => void deleteStaffMember(removing?.id).then(() => setRemoving(null))}
      />
    </div>
  );
}
