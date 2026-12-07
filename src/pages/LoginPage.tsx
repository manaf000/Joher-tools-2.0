import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { ArrowLeft, Wrench } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { requireSupabase } from '../lib/supabase';
import { extractErrorMessage } from '../lib/format';
import { strings } from '../constants/strings.en';
import { MotionDiv } from '../components/MotionCard';

export function LoginPage() {
  const { session, loading, passwordRecovery, clearPasswordRecovery, signOut } = useAuth();
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  if (!loading && session && !passwordRecovery) {
    return <Navigate to="/" replace />;
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        setErrorMsg(extractErrorMessage(error));
      }
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResetSent(false);
    setSubmitting(true);
    try {
      const sb = requireSupabase();
      const redirectTo = `${window.location.origin}/`;
      const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo });
      if (error) {
        setErrorMsg(extractErrorMessage(error));
      } else {
        setResetSent(true);
      }
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (newPassword.length < 6) {
      setErrorMsg(strings.auth.passwordTooShort);
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg(strings.auth.passwordMismatch);
      return;
    }
    setSubmitting(true);
    try {
      const sb = requireSupabase();
      const { error } = await sb.auth.updateUser({ password: newPassword });
      if (error) {
        setErrorMsg(extractErrorMessage(error));
      } else {
        clearPasswordRecovery();
      }
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="ambient-bg" aria-hidden="true">
        <div className="ambient-blob ambient-blob-mint" />
        <div className="ambient-blob ambient-blob-sky" />
      </div>

      <MotionDiv className="glass-card login-card" delay={0}>
        <div style={{ display: 'none', alignItems: 'center', gap: 10, marginBlockEnd: 18 }}>
          <span className="brand-mark" aria-hidden="true">
            <Wrench size={18} />
          </span>
          <span style={{ fontWeight: 700, fontSize: 18 }}>{strings.appName}</span>
        </div>

        {passwordRecovery ? (
          <form onSubmit={handleUpdatePassword} className="form-grid">
            <div>
              <h1 className="page-title" style={{ fontSize: 24 }}>
                {strings.auth.setNewPasswordTitle}
              </h1>
              <p className="caption" style={{ fontSize: 13, marginTop: 4 }}>
                {strings.auth.setNewPasswordSubtitle}
              </p>
            </div>

            {errorMsg && (
              <div className="alert-banner alert-error" role="alert">
                {errorMsg}
              </div>
            )}

            <div className="field">
              <label className="field-label" htmlFor="new-password">
                {strings.auth.newPassword}
              </label>
              <input
                id="new-password"
                type="password"
                className="input"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={6}
                autoComplete="new-password"
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="confirm-password">
                {strings.auth.confirmPassword}
              </label>
              <input
                id="confirm-password"
                type="password"
                className="input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={6}
                autoComplete="new-password"
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? strings.auth.updatingPassword : strings.auth.updatePasswordButton}
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setErrorMsg(null);
                void signOut();
              }}
            >
              <ArrowLeft size={16} />
              {strings.auth.backToSignIn}
            </button>
          </form>
        ) : mode === 'login' ? (
          <form onSubmit={handleLogin} className="form-grid">
            <div>
              <h1 className="page-title" style={{ fontSize: 24 }}>
                {strings.auth.signInTitle}
              </h1>
              <p className="caption" style={{ fontSize: 13, marginTop: 4 }}>
                {strings.auth.signInSubtitle}
              </p>
            </div>

            {errorMsg && (
              <div className="alert-banner alert-error" role="alert">
                {errorMsg}
              </div>
            )}

            <div className="field">
              <label className="field-label" htmlFor="login-email">
                {strings.auth.email}
              </label>
              <input
                id="login-email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="login-password">
                {strings.auth.password}
              </label>
              <input
                id="login-password"
                type="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? strings.auth.signingIn : strings.auth.signInButton}
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setErrorMsg(null);
                setResetSent(false);
                setMode('reset');
              }}
            >
              {strings.auth.forgotPassword}
            </button>
          </form>
        ) : (
          <form onSubmit={handleReset} className="form-grid">
            <div>
              <h1 className="page-title" style={{ fontSize: 24 }}>
                {strings.auth.resetTitle}
              </h1>
              <p className="caption" style={{ fontSize: 13, marginTop: 4 }}>
                {strings.auth.resetSubtitle}
              </p>
            </div>

            {errorMsg && (
              <div className="alert-banner alert-error" role="alert">
                {errorMsg}
              </div>
            )}

            {resetSent && (
              <div className="alert-banner alert-info" role="status">
                {strings.auth.resetSent}
              </div>
            )}

            <div className="field">
              <label className="field-label" htmlFor="reset-email">
                {strings.auth.email}
              </label>
              <input
                id="reset-email"
                type="email"
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? strings.auth.sendingResetLink : strings.auth.sendResetLink}
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setErrorMsg(null);
                setMode('login');
              }}
            >
              <ArrowLeft size={16} />
              {strings.auth.backToSignIn}
            </button>
          </form>
        )}
      </MotionDiv>
    </div>
  );
}
