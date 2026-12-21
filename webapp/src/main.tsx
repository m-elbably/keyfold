import './lib/storage-migration';
import { render } from 'preact';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { initI18n } from './lib/i18n';
import { registerKeyfoldServiceWorker } from './lib/pwa';
import './tailwind.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

// A tab opened before a deploy still asks for the old build's lazy chunks,
// which no longer exist. Reload once to pick up the new build; the timestamp
// stops a reload loop if the chunk is missing for some other reason.
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem('keyfold.chunkReloadAt') || 0);
  if (Date.now() - last < 10_000) return;
  sessionStorage.setItem('keyfold.chunkReloadAt', String(Date.now()));
  event.preventDefault();
  window.location.reload();
});

// Escape in an open styled dropdown closes that dropdown (the browser's default action, which
// still runs) and must not reach the dialog around it, which would close and drop its edits.
if (CSS.supports('selector(:open)')) {
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && event.target instanceof Element && event.target.closest('select:open')) event.stopImmediatePropagation();
  }, true);
}

const root = document.getElementById('root')!;
root.setAttribute('translate', 'no');

function renderApp(): void {
  render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
    root
  );
}

void initI18n().finally(() => {
  renderApp();
  registerKeyfoldServiceWorker();
});
