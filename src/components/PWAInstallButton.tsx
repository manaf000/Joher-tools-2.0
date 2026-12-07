import React, { useState } from 'react';
import { Download, Share, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall';
import { ModalSheet } from './ModalSheet';

export function PWAInstallButton({
  variant = 'pill',
  onAction,
}: {
  variant?: 'pill' | 'menu';
  onAction?: () => void;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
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
        <span>Install app</span>
      </button>
    ) : (
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => void handleInstallClick()}
        aria-label="Install app"
      >
        <Download size={15} />
        <span>Install app</span>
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
            <span>Install app</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowIOSGuide(true)}
            aria-label="Install app on iOS"
          >
            <Smartphone size={15} />
            <span>Install app</span>
          </button>
        )}

        <ModalSheet
          open={showIOSGuide}
          title="Install Johar Tools on iPhone / iPad"
          onClose={() => setShowIOSGuide(false)}
        >
          <div className="form-grid" style={{ gap: 14 }}>
            <div className="nested-tile" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p style={{ margin: 0, fontSize: 14 }}>
                1. Tap the{' '}
                <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Share size={14} /> Share
                </strong>{' '}
                button in Safari&apos;s toolbar.
              </p>
              <p style={{ margin: 0, fontSize: 14 }}>
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
              <p style={{ margin: 0, fontSize: 14 }}>
                3. Tap <strong>Add</strong> to launch Johar Tools full-screen from your home screen.
              </p>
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
                Got it
              </button>
            </div>
          </div>
        </ModalSheet>
      </>
    );
  }

  return null;
}
