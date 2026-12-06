import type { Role } from "@/types";

export const VALID_ROLES: readonly Role[] = ["praktikan", "asprak", "aslab"];

// Cek role valid
export function isValidAppRole(value: unknown): value is Role {
  return typeof value === "string" && (VALID_ROLES as readonly string[]).includes(value);
}

// Cek role asprak
export function isAsprakRole(role?: string | null): boolean {
  return role === "asprak";
}

// Cek role staf
export function isStaffRole(role?: string | null): boolean {
  return role === "asprak" || role === "aslab";
}
