import type { Role } from "@/types";

/** Role baku aplikasi. Satu-satunya daftar role yang berlaku. */
export const VALID_ROLES: readonly Role[] = ["praktikan", "asprak", "aslab"];

/**
 * Memvalidasi apakah nilai role dari Firestore termasuk role aplikasi yang didukung.
 */
export function isValidAppRole(value: unknown): value is Role {
  return typeof value === "string" && (VALID_ROLES as readonly string[]).includes(value);
}

/**
 * Mengembalikan true untuk pengguna dengan peran Asisten Praktikum (asprak).
 */
export function isAsprakRole(role?: string | null): boolean {
  return role === "asprak";
}

/**
 * Mengembalikan true untuk seluruh peran pengelola lab (asprak & aslab).
 */
export function isStaffRole(role?: string | null): boolean {
  return role === "asprak" || role === "aslab";
}
