// Rewrites incoming deep links before Expo Router resolves them.
//
// App Store Connect refuses a bare `nobodywho-chat://` as an in-app event
// deep link, so the event uses `nobodywho-chat://chat`. There is no `/chat`
// route (the chat is the home screen, `/`), so map it, and the bare scheme,
// to `/`. Any other link (`nobodywho-chat://settings`, …) passes through.

const SCHEME = 'nobodywho-chat://';
const HOME_ALIASES = new Set(['', 'chat']);

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (!path.startsWith(SCHEME)) return path;
    const route = path
      .slice(SCHEME.length)
      .split(/[?#]/)[0]
      .replace(/^\/+|\/+$/g, '');
    return HOME_ALIASES.has(route) ? '/' : path;
  } catch {
    return path;
  }
}
