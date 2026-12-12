export const EXPECTED_STAGING_PROJECT_REF = 'lgixsxwtvzoqfnkyqbgd'
export const EXPECTED_PRODUCTION_PROJECT_REF = 'pzejcnkyoavzchvwkyig'

export type AppEnvironmentValidation = {
  isStaging: boolean
  projectRef: string | null
  isConfigured: boolean
  configError: string | null
  authStorageKey: string
  storagePrefix: string
}

export function extractSupabaseProjectRef(url: string | undefined): string | null {
  if (!url) return null
  const trimmed = url.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null
    }
    const host = parsed.hostname.toLowerCase()
    const match = host.match(/^([a-z0-9-]+)\.supabase\.co$/)
    return match ? match[1] : null
  } catch {
    return null
  }
}

export function validateSupabaseEnvironment(params: {
  mode?: string
  appEnv?: string
  supabaseUrl?: string
  supabasePublishableKey?: string
}): AppEnvironmentValidation {
  const mode = (params.mode ?? '').trim().toLowerCase()
  const appEnv = (params.appEnv ?? '').trim().toLowerCase()
  const isStaging = mode === 'staging' || appEnv === 'staging'

  const url = params.supabaseUrl?.trim() ?? ''
  const key = params.supabasePublishableKey?.trim() ?? ''
  const projectRef = extractSupabaseProjectRef(url)

  const missingVars: string[] = []
  if (!url) missingVars.push('VITE_SUPABASE_URL')
  if (!key) missingVars.push('VITE_SUPABASE_PUBLISHABLE_KEY')

  const authStorageKey = isStaging
    ? `gfh-auth-staging-${projectRef ?? 'unconfigured'}`
    : projectRef
      ? `sb-${projectRef}-auth-token`
      : 'gfh-auth-default'

  const storagePrefix = isStaging
    ? `staging:${projectRef ?? 'unconfigured'}:`
    : ''

  if (missingVars.length > 0) {
    return {
      isStaging,
      projectRef,
      isConfigured: false,
      configError: `Missing Supabase environment variable(s): ${missingVars.join(', ')}. Check ${isStaging ? '.env.staging.local' : '.env.local'}.`,
      authStorageKey,
      storagePrefix,
    }
  }

  if (isStaging && projectRef !== EXPECTED_STAGING_PROJECT_REF) {
    return {
      isStaging: true,
      projectRef,
      isConfigured: false,
      configError: `Staging safety guard triggered: configured Supabase project (${projectRef ?? 'unknown'}) does not match expected staging project ${EXPECTED_STAGING_PROJECT_REF}. Refusing to initialize client.`,
      authStorageKey,
      storagePrefix,
    }
  }

  // Production safety: a production-mode build must never connect to the staging project
  // (or any unexpected project). Dev/test modes are unaffected.
  if (!isStaging && mode === 'production' && projectRef !== EXPECTED_PRODUCTION_PROJECT_REF) {
    return {
      isStaging: false,
      projectRef,
      isConfigured: false,
      configError: `Production safety guard triggered: configured Supabase project (${projectRef ?? 'unknown'}) does not match expected production project ${EXPECTED_PRODUCTION_PROJECT_REF}. Refusing to initialize client.`,
      authStorageKey,
      storagePrefix,
    }
  }

  return {
    isStaging,
    projectRef,
    isConfigured: true,
    configError: null,
    authStorageKey,
    storagePrefix,
  }
}

function readRuntimeEnv(): {
  mode?: string
  appEnv?: string
  supabaseUrl?: string
  supabasePublishableKey?: string
} {
  const metaEnv = (
    import.meta as ImportMeta & { env?: Record<string, string | undefined> }
  ).env
  if (!metaEnv) return {}
  return {
    mode: metaEnv.MODE,
    appEnv: metaEnv.VITE_APP_ENV,
    supabaseUrl: metaEnv.VITE_SUPABASE_URL,
    supabasePublishableKey: metaEnv.VITE_SUPABASE_PUBLISHABLE_KEY,
  }
}

export const runtimeAppEnvironment: AppEnvironmentValidation =
  validateSupabaseEnvironment(readRuntimeEnv())
