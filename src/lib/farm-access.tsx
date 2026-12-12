"use client";

import { createContext, useContext, type ReactNode } from "react";
import { getSupabase } from "./supabase";

export type FarmRole = "admin" | "assistant" | "none";
export type FarmAccess = {
  role: FarmRole;
  permissions: Record<string, boolean>;
  memberId: string | null;
  name: string | null;
  photoPath: string | null;
  mustChangePin: boolean;
};

const adminAccess: FarmAccess = { role: "admin", permissions: { all: true }, memberId: null, name: null, photoPath: null, mustChangePin: false };
const AccessContext = createContext<FarmAccess>(adminAccess);

export function FarmAccessProvider({ access, children }: { access: FarmAccess; children: ReactNode }) {
  return <AccessContext.Provider value={access}>{children}</AccessContext.Provider>;
}

export function useFarmAccess() { return useContext(AccessContext); }

export function can(access: FarmAccess, permission: string) {
  return access.role === "admin" || access.permissions.all === true || access.permissions[permission] === true;
}

export function PermissionGate({ permission, children, fallback = null }: { permission: string; children: ReactNode; fallback?: ReactNode }) {
  return can(useFarmAccess(), permission) ? <>{children}</> : <>{fallback}</>;
}

export async function loadFarmAccess(): Promise<FarmAccess> {
  const rpc = getSupabase().rpc.bind(getSupabase()) as unknown as (name: string, args?: Record<string, never>) => Promise<{ data: unknown; error: Error | null }>;
  const { data, error } = await rpc("my_farm_access");
  if (error) throw error;
  const row = data as Record<string, unknown> | null;
  return {
    role: row?.role === "admin" || row?.role === "assistant" ? row.role : "none",
    permissions: typeof row?.permissions === "object" && row.permissions !== null ? row.permissions as Record<string, boolean> : {},
    memberId: typeof row?.member_id === "string" ? row.member_id : null,
    name: typeof row?.name === "string" ? row.name : null,
    photoPath: typeof row?.photo_path === "string" ? row.photo_path : null,
    mustChangePin: row?.must_change_pin === true,
  };
}
