import { Platform } from 'react-native';
import { isHttpUrl } from 'helpers';
import { BINARY_BODY_SIGNATURES, URL_FETCH_MAX_BYTES } from '../constants/web';
import { decodeBytes, latin1, sniffCharset } from './charset';

const XHR_HEADERS_RECEIVED = 2;
const BINARY_SIGNATURE_BYTES = 8;
const IDENTITY_ENCODING = 'identity';

const looksBinary = (bytes: Uint8Array): boolean => {
  const head = latin1(bytes.subarray(0, BINARY_SIGNATURE_BYTES));
  return BINARY_BODY_SIGNATURES.some(signature => head.startsWith(signature));
};

export class FetchStatusError extends Error {
  constructor(
    readonly status: number,
    statusText: string,
  ) {
    super(`Fetch failed: ${status} ${statusText}`);
    this.name = 'FetchStatusError';
  }
}

const responseBytes = (xhr: XMLHttpRequest): Uint8Array => {
  const body: unknown = xhr.response;
  return body instanceof ArrayBuffer ? new Uint8Array(body) : new Uint8Array(0);
};

export { isHttpUrl };

const isPrivateIPv4 = (a: number, b: number): boolean =>
  a === 0 ||
  a === 10 ||
  a === 127 ||
  (a === 169 && b === 254) ||
  (a === 192 && b === 168) ||
  (a === 172 && b >= 16 && b <= 31) ||
  (a === 100 && b >= 64 && b <= 127);

const IPV4_PART = /^(?:0x[0-9a-f]+|0[0-7]*|[1-9]\d*)$/;

const parseIPv4Part = (part: string): number | null => {
  if (!IPV4_PART.test(part)) {
    return null;
  }

  if (part.startsWith('0x')) {
    return parseInt(part.slice(2), 16);
  }

  if (part.length > 1 && part.startsWith('0')) {
    return parseInt(part.slice(1), 8);
  }

  return Number(part);
};

const ipv4LeadingOctets = (host: string): [number, number] | null => {
  const parts = host.split('.');

  if (parts.length > 4) {
    return null;
  }

  const values: number[] = [];

  for (const part of parts) {
    const value = parseIPv4Part(part);

    if (value === null) {
      return null;
    }

    values.push(value);
  }

  const last = values.pop()!;

  if (values.some(value => value > 0xff)) {
    return null;
  }

  if (last > 2 ** (8 * (4 - values.length)) - 1) {
    return null;
  }

  const address =
    values.reduce(
      (total, value, index) => total + value * 2 ** (8 * (3 - index)),
      0,
    ) + last;

  return [
    Math.floor(address / 2 ** 24) % 256,
    Math.floor(address / 2 ** 16) % 256,
  ];
};

const ipv6Groups = (host: string): number[] | null => {
  const [head, tail, extra] = host.split('::');

  if (extra !== undefined) {
    return null;
  }

  const toGroups = (part: string | undefined): number[] | null => {
    if (!part) {
      return [];
    }

    const groups: number[] = [];

    for (const hextet of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(hextet)) {
        return null;
      }

      groups.push(parseInt(hextet, 16));
    }

    return groups;
  };

  const left = toGroups(head);
  const right = toGroups(tail);

  if (!left || !right) {
    return null;
  }

  if (tail === undefined) {
    return left.length === 8 ? left : null;
  }

  const gap = 8 - left.length - right.length;

  if (gap < 1) {
    return null;
  }

  return [...left, ...Array<number>(gap).fill(0), ...right];
};

// The well-known NAT64 prefix (64:ff9b::/96): the last 32 bits are the IPv4
// address the gateway forwards to, LAN ones included.
const NAT64_PREFIX = [0x64, 0xff9b, 0, 0, 0, 0];

// Public names that resolve to 127.0.0.1, for every subdomain too.
const LOOPBACK_DOMAINS = ['localhost', 'localtest.me', 'lvh.me'];

const IPV4_OCTET = /^\d{1,3}$/;

const isPrivateOctetRun = (parts: string[]): boolean =>
  parts.some((_, start) => {
    const run = parts.slice(start, start + 4);

    return (
      run.length === 4 &&
      run.every(part => IPV4_OCTET.test(part) && Number(part) <= 0xff) &&
      isPrivateIPv4(Number(run[0]), Number(run[1]))
    );
  });

// Wildcard DNS services (nip.io, sslip.io and their many clones) answer a name
// that spells an address with that address: `10.0.0.1.nip.io` or
// `app-192-168-1-1.sslip.io` reach the LAN with no IP literal in the url. The
// spelling is caught wherever it sits in the name, since the services differ.
const spellsPrivateIPv4 = (host: string): boolean => {
  const labels = host.split('.');

  return (
    isPrivateOctetRun(labels) ||
    labels.some(label => isPrivateOctetRun(label.split('-')))
  );
};

// Judges the name alone: JS can't resolve it, so a public name whose DNS
// points at a private address still gets through. What it catches is every
// literal form, the names that are loopback by definition, and the wildcard
// DNS spellings above.
export const isPrivateHost = (rawHost: string): boolean => {
  const host = rawHost
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');

  if (
    LOOPBACK_DOMAINS.some(
      domain => host === domain || host.endsWith(`.${domain}`),
    )
  ) {
    return true;
  }

  if (host.includes(':')) {
    if (/^f[cd]/.test(host) || /^fe[89ab]/.test(host)) {
      return true;
    }

    const embedded = host.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);

    if (embedded) {
      return isPrivateHost(embedded[1]!);
    }

    const groups = ipv6Groups(host);

    if (!groups) {
      return true;
    }

    if (groups.every(group => group === 0)) {
      return true;
    }

    if (groups.slice(0, 7).every(group => group === 0) && groups[7] === 1) {
      return true;
    }

    const mapped =
      groups.slice(0, 5).every(group => group === 0) &&
      (groups[5] === 0 || groups[5] === 0xffff);
    const nat64 = NAT64_PREFIX.every((group, index) => groups[index] === group);

    if (!mapped && !nat64) {
      return false;
    }

    return isPrivateIPv4(Math.floor(groups[6]! / 256), groups[6]! % 256);
  }

  const octets = ipv4LeadingOctets(host);

  if (octets) {
    return isPrivateIPv4(octets[0], octets[1]);
  }

  if (/^[\dx.]+$/i.test(host)) {
    return true;
  }

  return spellsPrivateIPv4(host);
};

const ASCII_HOST = /^[\x21-\x7e]*$/;

const foldHost = (host: string): string =>
  typeof host.normalize === 'function' ? host.normalize('NFKC') : host;

export const assertPublicHttpUrl = (url: string): string => {
  if (!isHttpUrl(url)) {
    throw new Error(`Refusing to fetch non-http(s) url: ${url}`);
  }

  let host: string;

  try {
    host = foldHost(new URL(url).hostname);
  } catch {
    throw new Error(`Refusing to fetch malformed url: ${url}`);
  }

  if (!ASCII_HOST.test(host)) {
    throw new Error(`Refusing to fetch a non-ASCII host: ${host}`);
  }

  if (isPrivateHost(host)) {
    throw new Error(`Refusing to fetch private-range host: ${host}`);
  }

  return host;
};

export const fetchTextWithLimit = (
  url: string,
  {
    timeoutMs,
    signal,
    headers = {},
    maxBytes = URL_FETCH_MAX_BYTES,
    contentTypePattern,
  }: {
    timeoutMs: number;
    signal?: AbortSignal;
    headers?: Record<string, string>;
    maxBytes?: number;
    contentTypePattern?: RegExp;
  },
): Promise<string> =>
  new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;

    const finish = (run: () => void) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      run();
    };
    const fail = (message: string) => {
      xhr.abort();
      finish(() => reject(new Error(message)));
    };

    const timer = setTimeout(() => fail(`Fetch timed out: ${url}`), timeoutMs);
    const onAbort = () => fail(`Fetch aborted: ${url}`);

    if (signal?.aborted) {
      finish(() => reject(new Error(`Fetch aborted: ${url}`)));
      return;
    }
    signal?.addEventListener('abort', onAbort);

    // XHR follows redirects natively and only shows where they ended: a hop
    // through a private address on the way to a public one isn't seen here.
    const refusePrivateRedirect = (): boolean => {
      const finalUrl = xhr.responseURL;

      if (!finalUrl || finalUrl === url) {
        return false;
      }

      try {
        assertPublicHttpUrl(finalUrl);
        return false;
      } catch {
        fail(`Refusing redirect to private url: ${finalUrl}`);
        return true;
      }
    };

    // The request asks for the body as sent (`identity`, below); on Android
    // one that comes back compressed anyway is refused rather than read: it
    // arrives still compressed, and the size caps can't vouch for what it
    // would inflate to. iOS inflates it itself and its progress counts the
    // inflated bytes, so the caps hold there and the page stays readable.
    const refuseEncodedBody = (): boolean => {
      if (Platform.OS !== 'android') {
        return false;
      }

      const encoding = xhr.getResponseHeader?.('content-encoding')?.trim();

      if (!encoding || encoding.toLowerCase() === IDENTITY_ENCODING) {
        return false;
      }

      fail(`Unsupported content encoding: ${encoding}`);
      return true;
    };

    xhr.onreadystatechange = () => {
      if (xhr.readyState !== XHR_HEADERS_RECEIVED) {
        return;
      }

      if (refusePrivateRedirect() || refuseEncodedBody()) {
        return;
      }

      const declaredLength = Number(
        xhr.getResponseHeader?.('content-length') ?? '',
      );

      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        fail(`Response too large: content-length ${declaredLength}`);
        return;
      }

      if (!contentTypePattern) {
        return;
      }

      const declared = xhr.getResponseHeader?.('content-type') ?? '';

      if (declared && !contentTypePattern.test(declared)) {
        fail(`Unsupported content type: ${declared}`);
      }
    };

    xhr.onprogress = (event: { loaded?: number }) => {
      if ((event?.loaded ?? 0) > maxBytes) {
        fail(`Response too large: over ${maxBytes} bytes`);
      }
    };

    xhr.onerror = () => finish(() => reject(new Error(`Fetch failed: ${url}`)));

    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        finish(() => reject(new FetchStatusError(xhr.status, xhr.statusText)));
        return;
      }

      if (refusePrivateRedirect() || refuseEncodedBody()) {
        return;
      }

      const bytes = responseBytes(xhr);

      if (bytes.byteLength > maxBytes) {
        finish(() =>
          reject(new Error(`Response too large: ${bytes.byteLength} bytes`)),
        );
        return;
      }

      if (contentTypePattern && looksBinary(bytes)) {
        finish(() =>
          reject(new Error(`Refusing to read a binary body: ${url}`)),
        );
        return;
      }

      const charset = sniffCharset(
        bytes,
        xhr.getResponseHeader?.('content-type'),
      );
      finish(() => resolve(decodeBytes(bytes, charset)));
    };

    try {
      xhr.open('GET', url);
      xhr.responseType = 'arraybuffer';

      for (const [name, value] of Object.entries(headers)) {
        xhr.setRequestHeader(name, value);
      }

      // Left unset, OkHttp (Android) asks for gzip on its own and inflates the
      // body natively: Content-Length goes, progress counts compressed bytes,
      // and the whole inflated body is buffered before the caps above see it,
      // so a small gzip bomb passed them all. With the encoding named, it
      // neither asks nor inflates, and the caps count real bytes.
      xhr.setRequestHeader('Accept-Encoding', IDENTITY_ENCODING);
      xhr.send();
    } catch (error) {
      finish(() => reject(error as Error));
    }
  });
