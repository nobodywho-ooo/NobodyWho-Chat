// Deep link

const SCHEME = 'nobodywho-chat://';
const HOME_ALIASES = new Set(['', 'chat']);

export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}) {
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
