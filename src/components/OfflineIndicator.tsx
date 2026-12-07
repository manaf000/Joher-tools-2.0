import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../lib/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="alert-banner alert-warning"
      style={{
        position: 'fixed',
        bottom: 16,
        left: 16,
        zIndex: 95,
        boxShadow: 'var(--shadow-float)',
        margin: 0,
      }}
    >
      <WifiOff size={16} style={{ flexShrink: 0 }} />
      <span>Offline mode — cached view is active.</span>
    </div>
  );
}
