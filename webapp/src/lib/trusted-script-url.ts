// The app's CSP enforces Trusted Types (require-trusted-types-for 'script'), so the
// browser only accepts a TrustedScriptURL for new Worker() and serviceWorker.register().
// This one policy hands those out, and only for same-origin URLs.
type ScriptUrlPolicy = { createScriptURL(url: string): unknown };
type TrustedTypesFactory = { createPolicy(name: string, rules: { createScriptURL(url: string): string }): ScriptUrlPolicy };

let policy: ScriptUrlPolicy | null = null;

function sameOrigin(url: string): string {
  const resolved = new URL(url, location.href);
  if (resolved.origin !== location.origin) throw new TypeError(`Refusing cross-origin script URL: ${resolved.origin}`);
  return resolved.href;
}

// Typed as string because DOM typings for Worker/register do not accept TrustedScriptURL yet.
export function trustedScriptUrl(url: string | URL): string {
  const href = sameOrigin(String(url));
  const factory = (globalThis as { trustedTypes?: TrustedTypesFactory }).trustedTypes;
  if (!factory) return href;
  policy ??= factory.createPolicy('keyfold', { createScriptURL: sameOrigin });
  return policy.createScriptURL(href) as string;
}
