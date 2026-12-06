import React from 'react';
import { Navigate } from 'react-router-dom';
import { LogOut, RotateCcw, ShieldAlert } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { strings } from '../constants/strings.en';
import { getPermissions } from '../lib/permissions';
import type { UserRole } from '../types/database';

interface RoleGateProps {
  allowedRoles?: UserRole[];
  children: React.ReactNode;
}

export function RoleGate({ allowedRoles, children }: RoleGateProps) {
  const {
    session,
    role,
    loading,
    contextLoading,
    contextError,
    passwordRecovery,
    retryContext,
    signOut,
  } = useAuth();
  const perms = getPermissions(role);

  if (loading || (session && !passwordRecovery && contextLoading && !role && !contextError)) {
    return (
      <div className="login-shell">
        <div className="glass-card login-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="skeleton" style={{ height: 28, width: '55%' }} />
          <div className="skeleton" style={{ height: 18, width: '80%' }} />
          <div className="skeleton" style={{ height: 44, width: '100%' }} />
        </div>
      </div>
    );
  }

  if (!session || passwordRecovery) {
    return <Navigate to="/login" replace />;
  }

  if (contextError) {
    return (
      <div className="login-shell">
        <div className="glass-card login-card state-box">
          <div className="state-icon">
            <ShieldAlert size={22} />
          </div>
          <h1 className="page-title" style={{ fontSize: 20 }}>
            Unable to load account access
          </h1>
          <p className="caption" style={{ fontSize: 14 }}>
            {contextError}
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button type="button" className="btn btn-primary" onClick={() => void retryContext()}>
              <RotateCcw size={16} />
              {strings.common.retry}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => void signOut()}>
              <LogOut size={16} />
              {strings.common.signOut}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (role === null && !perms.allowUnassignedRole) {
    return (
      <div className="login-shell">
        <div className="glass-card login-card state-box">
          <div className="state-icon">
            <ShieldAlert size={22} />
          </div>
          <h1 className="page-title" style={{ fontSize: 22 }}>
            {strings.auth.noAccessTitle}
          </h1>
          <p className="text-muted" style={{ margin: 0, fontSize: 14 }}>
            {strings.auth.noAccessBody}
          </p>
          <button type="button" className="btn btn-primary" onClick={() => void signOut()}>
            <LogOut size={16} />
            {strings.common.signOut}
          </button>
        </div>
      </div>
    );
  }

  if (!perms.canAccessRoute(allowedRoles)) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
