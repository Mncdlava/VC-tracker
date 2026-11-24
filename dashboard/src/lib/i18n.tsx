import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { STRINGS, type Lang, type Strings } from './strings.ts';

interface LangContextValue {
  lang: Lang;
  L: Strings;
  toggleLang: () => void;
}

const LangContext = createContext<LangContextValue | null>(null);

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem('numdeal-lang');
    if (saved === 'en' || saved === 'fr') return saved;
  } catch { /* storage blocked: fall back to English */ }
  return 'en';
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initialLang);
  useEffect(() => {
    document.documentElement.lang = lang;
    try { localStorage.setItem('numdeal-lang', lang); } catch { /* ignore */ }
  }, [lang]);
  const value = { lang, L: STRINGS[lang], toggleLang: () => setLang((l) => (l === 'en' ? 'fr' : 'en')) };
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): LangContextValue {
  const ctx = useContext(LangContext);
  if (!ctx) throw new Error('useLang must be used inside LangProvider');
  return ctx;
}
