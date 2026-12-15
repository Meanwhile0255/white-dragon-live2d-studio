import { Globe } from 'lucide-react';
import { LOCALES, useI18n, type Locale } from '../i18n/translations';

export function LanguageSwitcher() {
  const { locale, setLocale, t } = useI18n();
  const current = LOCALES.find((item) => item.id === locale)!;

  return (
    <label className="language-select md3-interactive" data-tooltip={`${t.switchLanguage} · ${current.nativeName}`}>
      <Globe size={17} aria-hidden="true" />
      <span aria-hidden="true">{current.shortCode}</span>
      <select
        aria-label={t.switchLanguage}
        value={locale}
        onChange={(event) => setLocale(event.target.value as Locale)}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
      >
        {LOCALES.map(({ id, nativeName, htmlLang }) => (
          <option key={id} value={id} lang={htmlLang}>{nativeName}</option>
        ))}
      </select>
    </label>
  );
}
