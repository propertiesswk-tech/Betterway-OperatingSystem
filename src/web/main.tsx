import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { startAutoUpdate } from './lib/autoUpdate';
import { applyLangToDocument, getLang } from './lib/i18n';
import { MetaProvider } from './lib/meta';
import { ToastProvider } from './lib/toast';
import { UiCustomizationProvider } from './lib/uiCustomization';
import './index.css';

// Enforce Sovereign DIFC Light mode (#F1EFE9 Alabaster) as default prior to mount
if (typeof document !== 'undefined') {
  try {
    const raw = localStorage.getItem('bwos_ui_prefs_v1');
    const parsed = raw ? JSON.parse(raw) : null;
    const theme = parsed?.theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    if (theme === 'dark') document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  } catch {
    document.documentElement.setAttribute('data-theme', 'light');
  }
  applyLangToDocument(getLang());
}

startAutoUpdate();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 25_000,
      refetchOnWindowFocus: false,
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <UiCustomizationProvider>
            <MetaProvider>
              <App />
            </MetaProvider>
          </UiCustomizationProvider>
        </ToastProvider>
      </QueryClientProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
