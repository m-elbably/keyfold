import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import preact from '@preact/preset-vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin } from 'vite';
import { BRAND } from '../shared/brand';
import { buildServiceWorkerSource } from './service-worker-source';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

function buildCacheVersion(isDemo: boolean, urls: string[]): string {
  const digest = createHash('sha256')
    .update(`${isDemo ? 'demo' : 'app'}\n${urls.join('\n')}`)
    .digest('hex')
    .slice(0, 16);
  return `${isDemo ? 'demo' : 'app'}-${digest}`;
}

function pwaServiceWorkerPlugin(isDemo: boolean): Plugin {
  return {
    name: 'keyfold-pwa-service-worker',
    generateBundle(_, bundle) {
      const urls = new Set<string>([
        '/',
        '/index.html',
        '/vault',
        '/manifest.webmanifest',
        '/brand-mark.svg',
        '/brand-mark-bg.svg',
        '/favicon.ico',
        '/favicon-32.png',
        '/apple-touch-icon.png',
        '/icon-192.png',
        '/icon-512.png',
        '/logo-64.png',
      ]);
      const buildUrls = new Set<string>(urls);

      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type !== 'chunk' && output.type !== 'asset') continue;
        if (fileName === 'sw.js' || fileName === 'robots.txt') continue;
        if (fileName.endsWith('.map')) continue;
        buildUrls.add(`/${fileName}`);
      }

      const sortedUrls = Array.from(buildUrls).sort();
      const version = buildCacheVersion(isDemo, Array.from(buildUrls).sort());
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: buildServiceWorkerSource(sortedUrls, version),
      });
    },
  };
}

function searchIndexPolicyPlugin(isDemo: boolean): Plugin {
  return {
    name: 'keyfold-search-index-policy',
    transformIndexHtml(rawHtml: string) {
      const html = rawHtml.replaceAll('%BRAND%', BRAND.name);
      if (isDemo) return html;
      return html.replace(
        '<meta name="viewport" content="width=device-width, initial-scale=1.0" />',
        '<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <meta name="robots" content="noindex, nofollow, noarchive, nosnippet" />'
      );
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'robots.txt',
        source: isDemo
          ? 'User-agent: *\nAllow: /\n'
          : 'User-agent: *\nDisallow: /\n',
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const isDemo = mode === 'demo';

  return {
    root: rootDir,
    plugins: [preact(), tailwindcss(), searchIndexPolicyPlugin(isDemo), pwaServiceWorkerPlugin(isDemo)],
    define: {
      __KEYFOLD_DEMO__: JSON.stringify(isDemo),
    },
    resolve: {
      alias: {
        '@/lib/demo': path.resolve(rootDir, isDemo ? 'src/lib/demo.ts' : 'src/lib/demo.empty.ts'),
        '@/lib/demo-brand-icons': path.resolve(
          rootDir,
          isDemo ? 'src/lib/demo-brand-icons.ts' : 'src/lib/demo.empty.ts'
        ),
        '@': path.resolve(rootDir, 'src'),
        '@shared': path.resolve(rootDir, '../shared'),
      },
    },
    build: {
      outDir: path.resolve(rootDir, '../dist'),
      emptyOutDir: true,
      sourcemap: false,
      target: 'esnext',
      chunkSizeWarningLimit: 800,
      rolldownOptions: {
        checks: {
          pluginTimings: false,
        },
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'shared',
                minShareCount: 2,
                minSize: 50 * 1024,
                priority: 10,
              },
              {
                name(id) {
                  const normalized = id.replace(/\\/g, '/');
                  const localeMatch = normalized.match(/\/src\/lib\/i18n\/locales\/(.+)\.ts$/);
                  return localeMatch && localeMatch[1] !== 'en' ? `i18n-${localeMatch[1]}` : null;
                },
                test: /[\\/]src[\\/]lib[\\/]i18n[\\/]locales[\\/]/,
                priority: 20,
              },
            ],
          },
        },
      },
    },
    server: {
      port: 5173,
      fs: {
        allow: [path.resolve(rootDir, '..')],
      },
      proxy: {
        '/api': 'http://127.0.0.1:8787',
        '/identity': 'http://127.0.0.1:8787',
        '/setup': 'http://127.0.0.1:8787',
        '/icons': 'http://127.0.0.1:8787',
        '/config': 'http://127.0.0.1:8787',
        '/notifications': 'http://127.0.0.1:8787',
        '/.well-known': 'http://127.0.0.1:8787',
      },
    },
  };
});
