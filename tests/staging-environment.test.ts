import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  EXPECTED_STAGING_PROJECT_REF,
  extractSupabaseProjectRef,
  validateSupabaseEnvironment,
} from '../src/utils/appEnvironment.ts'

describe('Isolated Staging Environment Safety & Storage Isolation', () => {
  it('extracts Supabase project ref safely from valid URLs and rejects invalid URLs', () => {
    assert.equal(
      extractSupabaseProjectRef('https://lgixsxwtvzoqfnkyqbgd.supabase.co'),
      EXPECTED_STAGING_PROJECT_REF
    )
    assert.equal(
      extractSupabaseProjectRef('https://pzejcnkyoavzchvwkyig.supabase.co/'),
      'pzejcnkyoavzchvwkyig'
    )
    assert.equal(extractSupabaseProjectRef('https://example.com'), null)
    assert.equal(extractSupabaseProjectRef('not-a-url'), null)
    assert.equal(extractSupabaseProjectRef(''), null)
  })

  it('allows staging mode only when targeting lgixsxwtvzoqfnkyqbgd with isolated storage keys', () => {
    const valid = validateSupabaseEnvironment({
      mode: 'staging',
      appEnv: 'staging',
      supabaseUrl: 'https://lgixsxwtvzoqfnkyqbgd.supabase.co',
      supabasePublishableKey: 'sb_publishable_test_key',
    })
    assert.equal(valid.isStaging, true)
    assert.equal(valid.isConfigured, true)
    assert.equal(valid.configError, null)
    assert.equal(valid.projectRef, EXPECTED_STAGING_PROJECT_REF)
    assert.equal(valid.storagePrefix, 'staging:lgixsxwtvzoqfnkyqbgd:')
    assert.equal(valid.authStorageKey, 'gfh-auth-staging-lgixsxwtvzoqfnkyqbgd')
  })

  it('fails safely if staging mode points to the development project or any non-staging project', () => {
    const devInStaging = validateSupabaseEnvironment({
      mode: 'staging',
      supabaseUrl: 'https://pzejcnkyoavzchvwkyig.supabase.co',
      supabasePublishableKey: 'sb_publishable_dev_key',
    })
    assert.equal(devInStaging.isStaging, true)
    assert.equal(devInStaging.isConfigured, false)
    assert.ok(devInStaging.configError?.includes(EXPECTED_STAGING_PROJECT_REF))

    const appEnvStagingWrongUrl = validateSupabaseEnvironment({
      mode: 'development',
      appEnv: 'staging',
      supabaseUrl: 'https://otherproject.supabase.co',
      supabasePublishableKey: 'sb_publishable_other_key',
    })
    assert.equal(appEnvStagingWrongUrl.isStaging, true)
    assert.equal(appEnvStagingWrongUrl.isConfigured, false)
    assert.ok(appEnvStagingWrongUrl.configError)
  })

  it('preserves default non-staging behavior and empty storage prefix in development/production', () => {
    const dev = validateSupabaseEnvironment({
      mode: 'development',
      supabaseUrl: 'https://pzejcnkyoavzchvwkyig.supabase.co',
      supabasePublishableKey: 'sb_publishable_dev_key',
    })
    assert.equal(dev.isStaging, false)
    assert.equal(dev.isConfigured, true)
    assert.equal(dev.configError, null)
    assert.equal(dev.storagePrefix, '')
    assert.equal(dev.authStorageKey, 'sb-pzejcnkyoavzchvwkyig-auth-token')
  })

  it('production-mode builds accept only the main project and refuse staging or unknown projects', () => {
    const ok = validateSupabaseEnvironment({
      mode: 'production',
      supabaseUrl: 'https://pzejcnkyoavzchvwkyig.supabase.co',
      supabasePublishableKey: 'sb_publishable_main_key',
    })
    assert.equal(ok.isStaging, false)
    assert.equal(ok.isConfigured, true)

    const stagingUrl = validateSupabaseEnvironment({
      mode: 'production',
      supabaseUrl: 'https://lgixsxwtvzoqfnkyqbgd.supabase.co',
      supabasePublishableKey: 'sb_publishable_staging_key',
    })
    assert.equal(stagingUrl.isConfigured, false)
    assert.ok(stagingUrl.configError?.includes('Production safety guard'))

    const unknown = validateSupabaseEnvironment({
      mode: 'production',
      supabaseUrl: 'https://otherproject.supabase.co',
      supabasePublishableKey: 'sb_publishable_other_key',
    })
    assert.equal(unknown.isConfigured, false)

    // Staging-mode build with VITE_APP_ENV=staging still works only against staging
    const staging = validateSupabaseEnvironment({
      mode: 'staging',
      appEnv: 'staging',
      supabaseUrl: 'https://lgixsxwtvzoqfnkyqbgd.supabase.co',
      supabasePublishableKey: 'sb_publishable_staging_key',
    })
    assert.equal(staging.isConfigured, true)
  })
})
