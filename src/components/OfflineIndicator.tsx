import { WifiOff } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { useOnlineStatus } from '../lib/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const { lang } = useLanguage();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="alert-banner alert-warning no-print"
      style={{
        position: 'fixed',
        bottom: 16,
        insetInlineStart: 16,
        zIndex: 95,
        boxShadow: 'var(--shadow-float)',
        margin: 0,
      }}
    >
      <WifiOff size={16} style={{ flexShrink: 0 }} />
      <span>
        {lang === 'ar' ? 'وضع عدم الاتصال — العرض المحفوظ نشط.' : 'Offline mode — cached view is active.'}
      </span>
    </div>
  );
}
