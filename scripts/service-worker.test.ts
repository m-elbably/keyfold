import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { buildServiceWorkerSource } from '../webapp/service-worker-source';

// Runs the generated service worker in a sandbox with in-memory caches and a scripted network.

const ORIGIN = 'https://vault.example.test';
const VERSION = 'app-test';
const SHELL = `keyfold-pwa-${VERSION}-shell`;
const RUNTIME = 'keyfold-pwa-runtime-v1';

type Handler = (url: URL) => Response | Promise<Response>;
type FakeRequest = { url: string; method: string; mode: string; destination: string };

function keyOf(input: string | FakeRequest | Request, ignoreSearch = false): string {
  const url = new URL(typeof input === 'string' ? input : input.url, ORIGIN);
  return ignoreSearch ? url.pathname : url.pathname + url.search;
}

class FakeCache {
  entries = new Map<string, Response>();
  async match(input: string | FakeRequest, options?: { ignoreSearch?: boolean }) {
    const wanted = keyOf(input, options?.ignoreSearch);
    for (const [key, response] of this.entries) {
      if ((options?.ignoreSearch ? new URL(key, ORIGIN).pathname : key) === wanted) return response.clone();
    }
    return undefined;
  }
  async put(input: string | FakeRequest, response: Response) { this.entries.set(keyOf(input), response); }
  async add(url: string) {
    const response = await this.fetcher(new URL(url, ORIGIN));
    if (!response.ok) throw new TypeError(`add failed: ${url}`);
    this.entries.set(keyOf(url), response);
  }
  async addAll(urls: string[]) { for (const url of urls) await this.add(url); }
  async keys() { return [...this.entries.keys()].map((key) => ({ url: new URL(key, ORIGIN).href })); }
  async delete(input: string | { url: string }) { return this.entries.delete(keyOf(input as string)); }
  constructor(private fetcher: (url: URL) => Promise<Response>) {}
}

function setup(precache: string[] = ['/', '/index.html', '/assets/app-1.js']) {
  let network: Handler = () => { throw new TypeError('Failed to fetch'); };
  const fetchLog: string[] = [];
  const doFetch = async (url: URL) => {
    fetchLog.push(url.pathname + url.search);
    return network(url);
  };
  const stores = new Map<string, FakeCache>();
  const listeners = new Map<string, (event: unknown) => void>();
  let skipped = false;
  let claimed = false;
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    skipWaiting: async () => { skipped = true; },
    clients: { claim: async () => { claimed = true; } },
  };
  const caches = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new FakeCache(doFetch));
      return stores.get(name)!;
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  vm.runInNewContext(buildServiceWorkerSource(precache, VERSION), {
    self, caches, URL, Response, Promise, Array, Set, console,
    fetch: (input: string | FakeRequest) => doFetch(new URL(typeof input === 'string' ? input : input.url, ORIGIN)),
  });

  async function lifecycle(type: 'install' | 'activate') {
    const waits: Promise<unknown>[] = [];
    listeners.get(type)!({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  }

  // Dispatches a fetch event; resolves to the response (or null when the worker let it pass).
  async function request(path: string, init: Partial<FakeRequest> = {}) {
    const waits: Promise<unknown>[] = [];
    let responded: Promise<Response> | null = null;
    const req: FakeRequest = { url: new URL(path, ORIGIN).href, method: 'GET', mode: 'cors', destination: '', ...init };
    listeners.get('fetch')!({ request: req, respondWith: (p: Promise<Response>) => { responded = p; }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    const response = responded ? await responded : null;
    await Promise.all(waits);
    return response;
  }
  const navigate = (path: string) => request(path, { mode: 'navigate', destination: 'document' });

  return {
    stores, fetchLog, lifecycle, request, navigate,
    setNetwork: (fn: Handler) => { network = fn; },
    get skipped() { return skipped; },
    get claimed() { return claimed; },
  };
}

const html = (body: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/html' } });
async function cachedText(sw: ReturnType<typeof setup>, cache: string, key: string) {
  const hit = await sw.stores.get(cache)?.match(key);
  return hit ? hit.text() : null;
}

test('install caches the shell, tolerates missing extras and activates at once', async () => {
  const sw = setup(['/', '/index.html', '/assets/app-1.js', '/gone.png']);
  sw.setNetwork((url) => (url.pathname === '/gone.png' ? new Response('', { status: 404 }) : html(`file ${url.pathname}`)));
  await sw.lifecycle('install');
  assert.equal(await cachedText(sw, SHELL, '/'), 'file /');
  assert.equal(await cachedText(sw, SHELL, '/assets/app-1.js'), 'file /assets/app-1.js');
  assert.equal(await cachedText(sw, SHELL, '/gone.png'), null);
  assert.equal(sw.skipped, true);
});

test('install fails when the shell itself cannot be cached', async () => {
  const sw = setup();
  sw.setNetwork((url) => (url.pathname === '/' ? new Response('', { status: 500 }) : html('ok')));
  await assert.rejects(sw.lifecycle('install'));
  assert.equal(sw.skipped, false);
});

test('activate removes old shell caches and pre-rename caches, keeps the current ones', async () => {
  const sw = setup();
  for (const name of [SHELL, RUNTIME, 'keyfold-pwa-app-old-shell', 'nodewarden-pwa-app-x-shell', 'unrelated-cache']) {
    sw.stores.set(name, new FakeCache(async () => html('')));
  }
  await sw.lifecycle('activate');
  assert.deepEqual([...sw.stores.keys()].sort(), [SHELL, RUNTIME, 'unrelated-cache'].sort());
  assert.equal(sw.claimed, true);
});

test('an online navigation gets the newly deployed page, not the cached one', async () => {
  const sw = setup();
  sw.setNetwork(() => html('<script src="/assets/app-1.js"></script>old'));
  await sw.lifecycle('install');

  // Deploy: the server now serves new HTML naming a new hashed bundle.
  sw.setNetwork((url) => (url.pathname.startsWith('/assets/') ? new Response(`js ${url.pathname}`) : html('<script src="/assets/app-2.js"></script>new')));
  const response = await sw.navigate('/vault');
  assert.equal(await response!.text(), '<script src="/assets/app-2.js"></script>new');

  // The fresh page becomes the offline copy, and the bundle it names is fetched ahead.
  assert.match((await cachedText(sw, SHELL, '/'))!, /new$/);
  assert.match((await cachedText(sw, SHELL, '/index.html'))!, /new$/);
  assert.equal(await cachedText(sw, RUNTIME, '/assets/app-2.js'), 'js /assets/app-2.js');
});

test('offline navigation falls back to the cached shell', async () => {
  const sw = setup();
  sw.setNetwork(() => html('shell'));
  await sw.lifecycle('install');
  sw.setNetwork(() => { throw new TypeError('Failed to fetch'); });
  assert.equal(await (await sw.navigate('/vault/some-item?x=1'))!.text(), 'shell');
});

test('a server error falls back to the cached shell; a 404 is passed through uncached', async () => {
  const sw = setup();
  sw.setNetwork(() => html('shell'));
  await sw.lifecycle('install');

  sw.setNetwork(() => html('bad gateway', 502));
  assert.equal(await (await sw.navigate('/vault'))!.text(), 'shell');

  sw.setNetwork(() => html('not found', 404));
  const notFound = await sw.navigate('/nope');
  assert.equal(notFound!.status, 404);
  assert.equal(await cachedText(sw, SHELL, '/'), 'shell', 'an error page never replaces the offline copy');
});

test('offline with nothing cached shows the branded offline page', async () => {
  const sw = setup();
  const response = await sw.navigate('/vault');
  assert.equal(response!.status, 200);
  assert.match(await response!.text(), /Keyfold/);
});

test('static assets are served cache first and stored after a network fetch', async () => {
  const sw = setup();
  sw.setNetwork((url) => new Response(`v1 ${url.pathname}`));
  await sw.lifecycle('install');

  sw.setNetwork((url) => new Response(`v2 ${url.pathname}`));
  sw.fetchLog.length = 0;
  assert.equal(await (await sw.request('/assets/app-1.js', { destination: 'script' }))!.text(), 'v1 /assets/app-1.js');
  assert.deepEqual(sw.fetchLog, [], 'a cached asset costs no request');

  assert.equal(await (await sw.request('/assets/lazy-9.js', { destination: 'script' }))!.text(), 'v2 /assets/lazy-9.js');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(await cachedText(sw, RUNTIME, '/assets/lazy-9.js'), 'v2 /assets/lazy-9.js');
});

test('API calls, writes and other origins are never handled', async () => {
  const sw = setup();
  assert.equal(await sw.request('/api/sync'), null);
  assert.equal(await sw.request('/identity/connect/token'), null);
  assert.equal(await sw.request('/notifications/hub', { mode: 'navigate' }), null);
  assert.equal(await sw.request('/assets/app-1.js', { method: 'POST' }), null);
  assert.equal(await sw.request('https://elsewhere.example/assets/a.js', { destination: 'script' }), null);
  assert.deepEqual(sw.fetchLog, []);
});

test('connector pages are never replaced with the app shell', async () => {
  const sw = setup();
  sw.setNetwork(() => html('shell'));
  await sw.lifecycle('install');
  sw.setNetwork(() => { throw new TypeError('Failed to fetch'); });
  const response = await sw.navigate('/webauthn-connector.html');
  assert.equal(response!.status, 503);
  assert.doesNotMatch(await response!.text(), /shell/);
});
