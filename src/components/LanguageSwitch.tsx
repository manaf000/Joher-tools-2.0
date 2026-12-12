import { useLanguage } from '../contexts/LanguageContext';

export function LanguageSwitch({ className = '' }: { className?: string }) {
  const { lang, setLang } = useLanguage();

  return (
    <div
      className={`lang-switch-pill no-print ${className}`.trim()}
      role="group"
      aria-label="Language switch"
    >
      <button
        type="button"
        className={`lang-switch-btn ${lang === 'en' ? 'is-active' : ''}`}
        aria-pressed={lang === 'en'}
        onClick={() => setLang('en')}
      >
        EN
      </button>
      <button
        type="button"
        className={`lang-switch-btn ${lang === 'ar' ? 'is-active' : ''}`}
        aria-pressed={lang === 'ar'}
        onClick={() => setLang('ar')}
      >
        عربي
      </button>
    </div>
  );
}
