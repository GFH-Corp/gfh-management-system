import {
  activeSupabaseProjectRef,
  isStagingEnvironment,
  supabaseConfigError,
} from '../lib/supabaseClient'

function StagingBanner() {
  if (!isStagingEnvironment) {
    return null
  }

  const hasSafetyError = Boolean(supabaseConfigError)

  return (
    <div
      className="gfh-staging-banner"
      role={hasSafetyError ? 'alert' : 'status'}
      aria-label="Staging environment indicator"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 9999,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.5rem',
        padding: '0.4rem 1rem',
        backgroundColor: hasSafetyError ? '#991b1b' : '#b45309',
        color: '#ffffff',
        fontSize: '0.8rem',
        fontWeight: 700,
        letterSpacing: '0.05em',
        textAlign: 'center',
        borderBottom: '1px solid rgba(255,255,255,0.2)',
      }}
    >
      <span>STAGING — TEST DATA</span>
      {hasSafetyError ? (
        <span style={{ fontWeight: 500, letterSpacing: 'normal' }}>
          {supabaseConfigError}
        </span>
      ) : (
        <span style={{ fontWeight: 500, letterSpacing: 'normal' }}>
          Isolated Supabase project ({activeSupabaseProjectRef})
        </span>
      )}
    </div>
  )
}

export default StagingBanner
