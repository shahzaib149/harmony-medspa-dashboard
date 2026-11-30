"use client";

import { useEffect, useState } from "react";
import { PROFILE_UPDATED_EVENT } from "./profile-events";

export type TeamMember = { id: string; full_name: string | null; avatar_url: string | null };

// One shared request per page load; every avatar on the page reads from it.
let cache: TeamMember[] | null = null;
let pending: Promise<TeamMember[]> | null = null;
const listeners = new Set<(team: TeamMember[]) => void>();

function load(force = false): Promise<TeamMember[]> {
  if (cache && !force) return Promise.resolve(cache);
  if (pending && !force) return pending;
  pending = fetch("/api/auth/team", { cache: force ? "no-store" : "default" })
    .then((response) => (response.ok ? response.json() : { team: [] }))
    .then((body: { team?: TeamMember[] }) => {
      cache = body.team ?? [];
      listeners.forEach((listener) => listener(cache!));
      return cache;
    })
    .catch(() => cache ?? [])
    .finally(() => { pending = null; });
  return pending;
}

const normalize = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();

/** Staff names and photos, plus a lookup by full name or first name (blog records store names, not ids). */
export function useTeam() {
  const [team, setTeam] = useState<TeamMember[]>(cache ?? []);

  useEffect(() => {
    listeners.add(setTeam);
    void load().then(setTeam);
    const refresh = () => void load(true);
    window.addEventListener(PROFILE_UPDATED_EVENT, refresh);
    return () => {
      listeners.delete(setTeam);
      window.removeEventListener(PROFILE_UPDATED_EVENT, refresh);
    };
  }, []);

  function photoFor(name: string | null | undefined): string | null {
    const wanted = normalize(name);
    if (!wanted) return null;
    const exact = team.find((member) => normalize(member.full_name) === wanted);
    if (exact) return exact.avatar_url;
    const byFirst = team.filter((member) => normalize(member.full_name).split(/\s+/)[0] === wanted.split(/\s+/)[0]);
    return byFirst.length === 1 ? byFirst[0].avatar_url : null;
  }

  function photoById(id: string | null | undefined): string | null {
    if (!id) return null;
    return team.find((member) => member.id === id)?.avatar_url ?? null;
  }

  return { team, photoFor, photoById };
}
