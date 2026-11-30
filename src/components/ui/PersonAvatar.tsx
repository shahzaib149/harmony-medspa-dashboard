"use client";

import { useState } from "react";
import s from "./person-avatar.module.css";

export function initialsOf(name: string | null | undefined) {
  return (name ?? "").split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "H";
}

/** A person's photo, or their initials in the same gold circle when there is no photo. */
export default function PersonAvatar({
  name,
  src,
  size = 32,
  className,
}: {
  name: string | null | undefined;
  src?: string | null;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const showPhoto = Boolean(src) && !failed;
  return (
    <span
      className={`${s.avatar} ${className ?? ""}`}
      style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.36)) }}
      aria-hidden="true"
    >
      {showPhoto ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src!} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}
