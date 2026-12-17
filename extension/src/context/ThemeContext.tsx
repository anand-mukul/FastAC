import React, { createContext, useContext, useState, useEffect } from 'react';

export type ThemeId = 'dark' | 'midnight' | 'slate' | 'emerald' | 'violet' | 'light';

export interface ThemeOption {
  id: ThemeId;
  name: string;
  description: string;
  previewBg: string;
  previewAccent: string;
  isDark: boolean;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'dark',
    name: 'Obsidian',
    description: 'Apple-inspired graphite obsidian with soft indigo accent',
    previewBg: '#0b0c10',
    previewAccent: '#5e5ce6',
    isDark: true,
  },
  {
    id: 'midnight',
    name: 'Midnight',
    description: 'Deep ocean cobalt with Apple electric blue',
    previewBg: '#060a14',
    previewAccent: '#0a84ff',
    isDark: true,
  },
  {
    id: 'slate',
    name: 'Slate',
    description: 'Pro monochrome carbon with crisp sky steel',
    previewBg: '#0e1116',
    previewAccent: '#38bdf8',
    isDark: true,
  },
  {
    id: 'emerald',
    name: 'Emerald',
    description: 'Pine carbon with vivid mint green accents',
    previewBg: '#070c0a',
    previewAccent: '#10b981',
    isDark: true,
  },
  {
    id: 'violet',
    name: 'Violet',
    description: 'Amethyst studio with luminous lilac accent',
    previewBg: '#0d0916',
    previewAccent: '#bf5af2',
    isDark: true,
  },
  {
    id: 'light',
    name: 'Daylight',
    description: 'Porcelain white cards on soft macOS neutral canvas',
    previewBg: '#f5f5f7',
    previewAccent: '#007aff',
    isDark: false,
  },
];

interface ThemeContextType {
  theme: ThemeId;
  setTheme: (theme: ThemeId) => void;
  toggleTheme: () => void;
  availableThemes: ThemeOption[];
}

const ThemeContext = createContext<ThemeContextType>({
  theme: 'dark',
  setTheme: () => {},
  toggleTheme: () => {},
  availableThemes: THEME_OPTIONS,
});

const THEME_STORAGE_KEY = 'fastac_theme_v1';

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeId>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved) {
        if (THEME_OPTIONS.some((t) => t.id === saved)) {
          return saved as ThemeId;
        }
        // Legacy migration mappings
        if (saved === 'gemini') return 'midnight';
        if (saved === 'cyberpunk' || saved === 'openai') return 'emerald';
        if (saved === 'dracula' || saved === 'claude') return 'violet';
        if (saved === 'nord') return 'slate';
      }
    } catch {}
    return 'dark';
  });

  const applyThemeToDOM = (t: ThemeId) => {
    const root = document.documentElement;
    root.dataset.theme = t;
    if (document.body) {
      document.body.dataset.theme = t;
    }
    if (t === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
    }
  };

  useEffect(() => {
    applyThemeToDOM(theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {}
  }, [theme]);

  const setTheme = (newTheme: ThemeId) => {
    setThemeState(newTheme);
  };

  const toggleTheme = () => {
    const order: ThemeId[] = ['dark', 'midnight', 'slate', 'emerald', 'violet', 'light'];
    const currentIndex = order.indexOf(theme);
    const nextTheme = order[(currentIndex + 1) % order.length];
    setTheme(nextTheme);
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme, availableThemes: THEME_OPTIONS }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => useContext(ThemeContext);

