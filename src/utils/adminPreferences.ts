import { safeStorageGet, safeStorageSet } from './storage.ts'

export const ADMIN_THEME_STORAGE_KEY = 'gfh-admin-theme'
export const ADMIN_SIDEBAR_STORAGE_KEY = 'gfh-admin-sidebar-collapsed'

export type AdminTheme = 'light' | 'dark'

/** Reads only the non-sensitive light/dark UI preference from localStorage. */
export function loadAdminTheme(): AdminTheme {
  const stored = safeStorageGet('local', ADMIN_THEME_STORAGE_KEY)
  return stored === 'dark' ? 'dark' : 'light'
}

/** Persists the administrator portal light/dark UI preference. */
export function saveAdminTheme(theme: AdminTheme): boolean {
  return safeStorageSet('local', ADMIN_THEME_STORAGE_KEY, theme)
}

/** Reads the non-sensitive collapsed sidebar state preference. */
export function loadAdminSidebarCollapsed(): boolean {
  return safeStorageGet('local', ADMIN_SIDEBAR_STORAGE_KEY) === 'true'
}

/** Persists the non-sensitive collapsed sidebar state preference. */
export function saveAdminSidebarCollapsed(collapsed: boolean): boolean {
  return safeStorageSet(
    'local',
    ADMIN_SIDEBAR_STORAGE_KEY,
    collapsed ? 'true' : 'false'
  )
}
