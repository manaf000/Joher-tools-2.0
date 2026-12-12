import { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall';
import { useLanguage } from '../contexts/LanguageContext';
import { ModalSheet } from './ModalSheet';

export function PWAInstallButton({
  variant = 'pill',
  onAction,
}: {
  variant?: 'pill' | 'menu';
  onAction?: () => void;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { t } = useLanguage();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    onAction?.();
    await install();
  };

  if (isInstallable) {
    return variant === 'menu' ? (
      <button type="button" className="dropdown-item-btn" onClick={() => void handleInstallClick()}>
        <Download size={18} />
        <span>{t.pwa.installApp}</span>
      </button>
    ) : (
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => void handleInstallClick()}
        aria-label={t.pwa.installApp}
      >
        <Download size={15} />
        <span>{t.pwa.installApp}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        {variant === 'menu' ? (
          <button
            type="button"
            className="dropdown-item-btn"
            onClick={() => {
              setShowIOSGuide(true);
            }}
          >
            <Smartphone size={18} />
            <span>{t.pwa.installApp}</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowIOSGuide(true)}
            aria-label={t.pwa.installApp}
          >
            <Smartphone size={15} />
            <span>{t.pwa.installApp}</span>
          </button>
        )}

        <ModalSheet
          open={showIOSGuide}
          title={t.pwa.iosTitle}
          onClose={() => setShowIOSGuide(false)}
        >
          <div className="form-grid" style={{ gap: 14 }}>
            <div className="nested-tile" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p style={{ margin: 0, fontSize: 14 }}>{t.pwa.iosStep1}</p>
              <p style={{ margin: 0, fontSize: 14 }}>{t.pwa.iosStep2}</p>
              <p style={{ margin: 0, fontSize: 14 }}>{t.pwa.iosStep3}</p>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setShowIOSGuide(false);
                  onAction?.();
                }}
              >
                {t.pwa.gotIt}
              </button>
            </div>
          </div>
        </ModalSheet>
      </>
    );
  }

  return null;
}
