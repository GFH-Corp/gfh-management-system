import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { runtimeAppEnvironment } from '../utils/appEnvironment.ts'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim()
const supabasePublishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

export const isStagingEnvironment = runtimeAppEnvironment.isStaging
export const activeSupabaseProjectRef = runtimeAppEnvironment.projectRef
export const isSupabaseConfigured = runtimeAppEnvironment.isConfigured
export const supabaseConfigError: string | null =
  runtimeAppEnvironment.configError

export const supabase: SupabaseClient | null =
  !(import.meta.env.DEV && import.meta.env.MODE === 'academic') &&
  isSupabaseConfigured && supabaseUrl && supabasePublishableKey
    ? createClient(supabaseUrl, supabasePublishableKey, {
        auth: {
          storageKey: runtimeAppEnvironment.authStorageKey,
        },
      })
    : null

export function getSupabaseClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      supabaseConfigError || 'Supabase client is not configured.'
    )
  }
  return supabase
}

export type SupabaseConnectionResult = {
  ok: boolean
  count: number
  categories: Record<string, unknown>[]
  error: string | null
}

/**
 * Verifies connectivity to Supabase by querying the categories table.
 * Handles missing configuration and query/network errors gracefully.
 */
export async function testSupabaseConnection(): Promise<SupabaseConnectionResult> {
  if (!supabase) {
    return {
      ok: false,
      count: 0,
      categories: [],
      error: supabaseConfigError || 'Supabase client is not configured.',
    }
  }

  try {
    const { data, error } = await supabase.from('categories').select('*')

    if (error) {
      return {
        ok: false,
        count: 0,
        categories: [],
        error: error.message,
      }
    }

    const rows = Array.isArray(data) ? data : []
    return {
      ok: true,
      count: rows.length,
      categories: rows,
      error: null,
    }
  } catch (err) {
    return {
      ok: false,
      count: 0,
      categories: [],
      error:
        err instanceof Error
          ? err.message
          : 'Unexpected error connecting to Supabase.',
    }
  }
}
