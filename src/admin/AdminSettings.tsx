import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { useAuth } from '../context/useAuth.ts'
import {
  fetchAdminOwnProfile,
  requestAdminEmailChange,
  saveAdminOwnProfile,
  updateAdminPassword,
} from '../services/adminAccountService.ts'
import {
  MIN_ADMIN_PASSWORD_LENGTH,
  normalizeAdminPhoneDigits,
} from '../utils/adminAccountModel.ts'
import { toNationalPhoneDigits } from '../utils/customerProfile.ts'
import { useAdminOutletContext } from './adminOutletContext.ts'
import { AdminStatusPill } from './components/shared/AdminStatusPill.tsx'
import './styles/adminReports.css'

function AdminSettings() {
  const { admin, theme, onAuthErrorRecheck } = useAdminOutletContext()
  const { verifyAdminSession } = useAuth()

  // Personal profile state
  const [profileLoading, setProfileLoading] = useState(true)
  const [savedFirstName, setSavedFirstName] = useState(admin.firstName)
  const [savedLastName, setSavedLastName] = useState(admin.lastName)
  const [savedPhoneDigits, setSavedPhoneDigits] = useState('')

  const [firstName, setFirstName] = useState(admin.firstName)
  const [lastName, setLastName] = useState(admin.lastName)
  const [phoneDigits, setPhoneDigits] = useState('')
  const [profileSaving, setProfileSaving] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [profileSuccess, setProfileSuccess] = useState('')

  // Email change state
  const [newEmail, setNewEmail] = useState('')
  const [emailSaving, setEmailSaving] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [emailSuccess, setEmailSuccess] = useState('')

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [passwordError, setPasswordError] = useState('')
  const [passwordSuccess, setPasswordSuccess] = useState('')

  useEffect(() => {
    let active = true
    void Promise.resolve()
      .then(() => {
        if (!active) return null
        setProfileLoading(true)
        return fetchAdminOwnProfile(admin.id)
      })
      .then((profile) => {
        if (!active || profile === undefined) return
        const nextFirst = profile?.firstName ?? admin.firstName
        const nextLast = profile?.lastName ?? admin.lastName
        const nextPhone = profile?.phone
          ? toNationalPhoneDigits(profile.phone)
          : ''
        setSavedFirstName(nextFirst)
        setSavedLastName(nextLast)
        setSavedPhoneDigits(nextPhone)
        setFirstName(nextFirst)
        setLastName(nextLast)
        setPhoneDigits(nextPhone)
      })
      .finally(() => {
        if (active) setProfileLoading(false)
      })
    return () => {
      active = false
    }
  }, [admin.firstName, admin.id, admin.lastName])

  const profileDirty =
    firstName.trim() !== savedFirstName.trim() ||
    lastName.trim() !== savedLastName.trim() ||
    normalizeAdminPhoneDigits(phoneDigits) !== savedPhoneDigits

  const emailDirty = newEmail.trim().length > 0
  const passwordDirty =
    currentPassword.length > 0 ||
    newPassword.length > 0 ||
    confirmPassword.length > 0

  async function handleProfileSubmit(event: FormEvent) {
    event.preventDefault()
    if (profileSaving) return
    setProfileError('')
    setProfileSuccess('')
    setProfileSaving(true)

    const result = await saveAdminOwnProfile(admin.id, {
      firstName,
      lastName,
      phoneDigits,
    })

    if (!result.ok) {
      setProfileSaving(false)
      setProfileError(result.message)
      if (result.requiresReauth) {
        void onAuthErrorRecheck('session_rejected')
      }
      return
    }

    const nextDigits = result.data.phone
      ? toNationalPhoneDigits(result.data.phone)
      : ''
    setSavedFirstName(result.data.firstName)
    setSavedLastName(result.data.lastName)
    setSavedPhoneDigits(nextDigits)
    setFirstName(result.data.firstName)
    setLastName(result.data.lastName)
    setPhoneDigits(nextDigits)

    await verifyAdminSession({ forceServerCheck: true }).catch(() => undefined)
    setProfileSaving(false)
    setProfileSuccess(result.message)
  }

  function handleProfileCancel() {
    setFirstName(savedFirstName)
    setLastName(savedLastName)
    setPhoneDigits(savedPhoneDigits)
    setProfileError('')
    setProfileSuccess('')
  }

  async function handleEmailSubmit(event: FormEvent) {
    event.preventDefault()
    if (emailSaving) return
    setEmailError('')
    setEmailSuccess('')
    setEmailSaving(true)

    const result = await requestAdminEmailChange(
      admin.id,
      admin.email,
      newEmail
    )

    if (!result.ok) {
      setEmailSaving(false)
      setEmailError(result.message)
      if (result.requiresReauth) {
        void onAuthErrorRecheck('session_rejected')
      }
      return
    }

    setNewEmail('')
    if (result.data.immediate) {
      await verifyAdminSession({ forceServerCheck: true }).catch(() => undefined)
    }
    setEmailSaving(false)
    setEmailSuccess(result.message)
  }

  function handleEmailCancel() {
    setNewEmail('')
    setEmailError('')
    setEmailSuccess('')
  }

  async function handlePasswordSubmit(event: FormEvent) {
    event.preventDefault()
    if (passwordSaving) return
    setPasswordError('')
    setPasswordSuccess('')
    setPasswordSaving(true)

    const result = await updateAdminPassword(admin.id, admin.email, {
      currentPassword,
      newPassword,
      confirmPassword,
    })

    setPasswordSaving(false)

    if (!result.ok) {
      setPasswordError(result.message)
      if (result.requiresReauth) {
        void onAuthErrorRecheck('session_rejected')
      }
      return
    }

    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setPasswordSuccess(result.message)
  }

  function handlePasswordCancel() {
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setPasswordError('')
    setPasswordSuccess('')
  }

  return (
    <div className="adm67-page">
      <section className="admin-welcome-banner">
        <div className="admin-welcome-copy">
          <h1>Account Settings</h1>
          <p>
            Manage your personal administrator profile, sign-in email, and
            account password. Changes apply strictly to your own account.
          </p>
        </div>
      </section>

      {/* Account Overview & Read-only Role */}
      <section className="admin-card" aria-labelledby="account-overview-title">
        <div className="admin-card-header">
          <div>
            <h2 id="account-overview-title" className="admin-card-title">
              Account Overview
            </h2>
            <p className="admin-card-subtitle">
              Your authenticated identity and backend-enforced access role.
            </p>
          </div>
          <AdminStatusPill label="Role: Administrator (Read-Only)" tone="info" />
        </div>

        <dl className="adm67-account-overview-grid">
          <div className="adm67-account-meta-item">
            <dt>Display Name</dt>
            <dd>{admin.displayName}</dd>
          </div>
          <div className="adm67-account-meta-item">
            <dt>Sign-In Email</dt>
            <dd>{admin.email}</dd>
          </div>
          <div className="adm67-account-meta-item">
            <dt>Account Role</dt>
            <dd>
              Administrator{' '}
              <span className="adm67-readonly-tag">Read-only</span>
            </dd>
          </div>
          <div className="adm67-account-meta-item">
            <dt>Portal Appearance</dt>
            <dd>
              {theme === 'dark' ? 'Dark Mode' : 'Light Mode'} (toggle in top bar)
            </dd>
          </div>
        </dl>
      </section>

      <div className="adm67-account-grid">
        {/* Personal Information */}
        <section className="admin-card" aria-labelledby="personal-info-title">
          <div className="admin-card-header">
            <div>
              <h2 id="personal-info-title" className="admin-card-title">
                Personal Information
              </h2>
              <p className="admin-card-subtitle">
                Update your name and contact mobile number stored on your
                profile.
              </p>
            </div>
          </div>

          {profileError && (
            <div className="adm67-banner danger" role="alert">
              {profileError}
            </div>
          )}
          {profileSuccess && (
            <div className="adm67-banner success" role="status">
              {profileSuccess}
            </div>
          )}

          <form
            className="adm67-account-form"
            onSubmit={(e) => void handleProfileSubmit(e)}
            noValidate
          >
            <div className="adm67-form-row-2">
              <label className="adm67-form-field">
                <span>First name</span>
                <input
                  type="text"
                  className="admin-input"
                  value={firstName}
                  maxLength={80}
                  autoComplete="given-name"
                  disabled={profileLoading || profileSaving}
                  onChange={(e) => {
                    setFirstName(e.target.value)
                    setProfileError('')
                    setProfileSuccess('')
                  }}
                  required
                />
              </label>

              <label className="adm67-form-field">
                <span>Last name</span>
                <input
                  type="text"
                  className="admin-input"
                  value={lastName}
                  maxLength={80}
                  autoComplete="family-name"
                  disabled={profileLoading || profileSaving}
                  onChange={(e) => {
                    setLastName(e.target.value)
                    setProfileError('')
                    setProfileSuccess('')
                  }}
                  required
                />
              </label>
            </div>

            <label className="adm67-form-field">
              <span>Mobile number (optional)</span>
              <div className="adm67-phone-input">
                <span className="adm67-phone-prefix" aria-hidden="true">
                  +63
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  className="admin-input"
                  placeholder="9171234567"
                  value={phoneDigits}
                  maxLength={10}
                  autoComplete="tel-national"
                  disabled={profileLoading || profileSaving}
                  onChange={(e) => {
                    setPhoneDigits(e.target.value.replace(/\D/g, '').slice(0, 10))
                    setProfileError('')
                    setProfileSuccess('')
                  }}
                />
              </div>
              <small className="adm67-field-hint">
                Enter a 10-digit Philippine mobile number starting with 9, or
                leave blank.
              </small>
            </label>

            <label className="adm67-form-field">
              <span>Assigned role</span>
              <input
                type="text"
                className="admin-input adm67-readonly-input"
                value="Administrator"
                readOnly
                aria-readonly="true"
              />
              <small className="adm67-field-hint">
                Account roles are enforced by the backend and cannot be changed
                here.
              </small>
            </label>

            <div className="adm67-form-actions">
              <button
                type="submit"
                className="admin-btn primary"
                disabled={profileLoading || profileSaving || !profileDirty}
              >
                {profileSaving ? 'Saving...' : 'Save changes'}
              </button>
              <button
                type="button"
                className="admin-btn"
                disabled={profileLoading || profileSaving || !profileDirty}
                onClick={handleProfileCancel}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>

        {/* Sign-In Email & Password Security */}
        <div className="adm67-account-stack">
          <section className="admin-card" aria-labelledby="email-settings-title">
            <div className="admin-card-header">
              <div>
                <h2 id="email-settings-title" className="admin-card-title">
                  Email Address
                </h2>
                <p className="admin-card-subtitle">
                  Update the email address used to sign in to your administrator
                  account. Verification is required before changes take effect.
                </p>
              </div>
            </div>

            {emailError && (
              <div className="adm67-banner danger" role="alert">
                {emailError}
              </div>
            )}
            {emailSuccess && (
              <div className="adm67-banner success" role="status">
                {emailSuccess}
              </div>
            )}

            <form
              className="adm67-account-form"
              onSubmit={(e) => void handleEmailSubmit(e)}
              noValidate
            >
              <label className="adm67-form-field">
                <span>Current email</span>
                <input
                  type="email"
                  className="admin-input adm67-readonly-input"
                  value={admin.email}
                  readOnly
                  aria-readonly="true"
                />
              </label>

              <label className="adm67-form-field">
                <span>New email address</span>
                <input
                  type="email"
                  className="admin-input"
                  placeholder="name@company.com"
                  value={newEmail}
                  autoComplete="email"
                  disabled={emailSaving}
                  onChange={(e) => {
                    setNewEmail(e.target.value)
                    setEmailError('')
                    setEmailSuccess('')
                  }}
                />
              </label>

              <div className="adm67-form-actions">
                <button
                  type="submit"
                  className="admin-btn primary"
                  disabled={emailSaving || !emailDirty}
                >
                  {emailSaving ? 'Updating...' : 'Update email'}
                </button>
                <button
                  type="button"
                  className="admin-btn"
                  disabled={emailSaving || !emailDirty}
                  onClick={handleEmailCancel}
                >
                  Cancel
                </button>
              </div>
            </form>
          </section>

          <section
            className="admin-card"
            aria-labelledby="password-settings-title"
          >
            <div className="admin-card-header">
              <div>
                <h2 id="password-settings-title" className="admin-card-title">
                  Change Password
                </h2>
                <p className="admin-card-subtitle">
                  Confirm your current password before choosing a new password
                  of at least {MIN_ADMIN_PASSWORD_LENGTH} characters.
                </p>
              </div>
            </div>

            {passwordError && (
              <div className="adm67-banner danger" role="alert">
                {passwordError}
              </div>
            )}
            {passwordSuccess && (
              <div className="adm67-banner success" role="status">
                {passwordSuccess}
              </div>
            )}

            <form
              className="adm67-account-form"
              onSubmit={(e) => void handlePasswordSubmit(e)}
              noValidate
            >
              <label className="adm67-form-field">
                <span>Current password</span>
                <input
                  type="password"
                  className="admin-input"
                  value={currentPassword}
                  autoComplete="current-password"
                  disabled={passwordSaving}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value)
                    setPasswordError('')
                    setPasswordSuccess('')
                  }}
                />
              </label>

              <div className="adm67-form-row-2">
                <label className="adm67-form-field">
                  <span>New password</span>
                  <input
                    type="password"
                    className="admin-input"
                    value={newPassword}
                    autoComplete="new-password"
                    disabled={passwordSaving}
                    onChange={(e) => {
                      setNewPassword(e.target.value)
                      setPasswordError('')
                      setPasswordSuccess('')
                    }}
                  />
                </label>

                <label className="adm67-form-field">
                  <span>Confirm new password</span>
                  <input
                    type="password"
                    className="admin-input"
                    value={confirmPassword}
                    autoComplete="new-password"
                    disabled={passwordSaving}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value)
                      setPasswordError('')
                      setPasswordSuccess('')
                    }}
                  />
                </label>
              </div>

              <small className="adm67-field-hint">
                Minimum {MIN_ADMIN_PASSWORD_LENGTH} characters and different
                from your current password.
              </small>

              <div className="adm67-form-actions">
                <button
                  type="submit"
                  className="admin-btn primary"
                  disabled={passwordSaving || !passwordDirty}
                >
                  {passwordSaving ? 'Updating...' : 'Update password'}
                </button>
                <button
                  type="button"
                  className="admin-btn"
                  disabled={passwordSaving || !passwordDirty}
                  onClick={handlePasswordCancel}
                >
                  Cancel
                </button>
              </div>
            </form>
          </section>
        </div>
      </div>
    </div>
  )
}

export default AdminSettings
