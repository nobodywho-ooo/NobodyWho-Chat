import { Platform } from 'react-native';
import {
  isHttpUrl,
  isPrivateHost,
  assertPublicHttpUrl,
  fetchTextWithLimit,
} from '../security/outboundFetch';

declare const TextEncoder: {
  new (): { encode: (input?: string) => Uint8Array };
};

describe('isHttpUrl', () => {
  it('accepts http(s), case-insensitively', () => {
    expect(isHttpUrl('http://x.com')).toBe(true);
    expect(isHttpUrl('https://x.com')).toBe(true);
    expect(isHttpUrl('HTTPS://x.com')).toBe(true);
  });

  it('rejects other schemes and protocol-relative urls', () => {
    expect(isHttpUrl('file:///etc/passwd')).toBe(false);
    expect(isHttpUrl('ftp://x.com')).toBe(false);
    expect(isHttpUrl(`${'java'}script:alert(1)`)).toBe(false);
    expect(isHttpUrl('//x.com')).toBe(false);
  });
});

describe('isPrivateHost', () => {
  it('flags loopback and localhost', () => {
    expect(isPrivateHost('localhost')).toBe(true);
    expect(isPrivateHost('foo.localhost')).toBe(true);
    expect(isPrivateHost('127.0.0.1')).toBe(true);
    expect(isPrivateHost('127.5.5.5')).toBe(true);
    expect(isPrivateHost('::1')).toBe(true);
    expect(isPrivateHost('[::1]')).toBe(true);
  });

  it('flags RFC-1918, link-local and CGNAT ranges', () => {
    expect(isPrivateHost('10.0.0.5')).toBe(true);
    expect(isPrivateHost('192.168.1.1')).toBe(true);
    expect(isPrivateHost('172.16.0.1')).toBe(true);
    expect(isPrivateHost('172.31.255.255')).toBe(true);
    expect(isPrivateHost('169.254.169.254')).toBe(true);
    expect(isPrivateHost('100.64.0.1')).toBe(true);
    expect(isPrivateHost('0.0.0.0')).toBe(true);
  });

  it('flags IPv6 ULA and link-local prefixes', () => {
    expect(isPrivateHost('fe80::1')).toBe(true);
    expect(isPrivateHost('fc00::1')).toBe(true);
    expect(isPrivateHost('fd12:3456::1')).toBe(true);
  });

  it('allows public hosts and public IPs, incl. range boundaries', () => {
    expect(isPrivateHost('example.com')).toBe(false);
    expect(isPrivateHost('8.8.8.8')).toBe(false);
    expect(isPrivateHost('11.0.0.1')).toBe(false);
    expect(isPrivateHost('172.15.0.1')).toBe(false);
    expect(isPrivateHost('172.32.0.1')).toBe(false);
    expect(isPrivateHost('100.63.0.1')).toBe(false);
    expect(isPrivateHost('100.128.0.1')).toBe(false);
  });

  it('flags loopback and RFC-1918 written in short inet_aton form', () => {
    expect(isPrivateHost('127.1')).toBe(true);
    expect(isPrivateHost('127.0.1')).toBe(true);
    expect(isPrivateHost('10.1')).toBe(true);
    expect(isPrivateHost('192.168.1')).toBe(true);
    expect(isPrivateHost('172.16.1')).toBe(true);
    expect(isPrivateHost('2130706433')).toBe(true);
  });

  it('flags octal and hex spellings', () => {
    expect(isPrivateHost('0177.0.0.1')).toBe(true);
    expect(isPrivateHost('0x7f.0.0.1')).toBe(true);
    expect(isPrivateHost('0x7f000001')).toBe(true);
    expect(isPrivateHost('0xc0.0xa8.0x0.0x1')).toBe(true);
  });

  it('flags a trailing-dot host', () => {
    expect(isPrivateHost('127.0.0.1.')).toBe(true);
  });

  it('flags IPv4 carried in the low 32 bits of an IPv6 literal', () => {
    expect(isPrivateHost('::ffff:7f00:1')).toBe(true);
    expect(isPrivateHost('::ffff:127.0.0.1')).toBe(true);
    expect(isPrivateHost('::ffff:c0a8:1')).toBe(true);
    expect(isPrivateHost('::1')).toBe(true);
    expect(isPrivateHost('::')).toBe(true);
  });

  it('still allows public addresses written the same ways', () => {
    expect(isPrivateHost('8.8.8.8.')).toBe(false);
    expect(isPrivateHost('134744072')).toBe(false);
    expect(isPrivateHost('0x8.8.8.8')).toBe(false);
    expect(isPrivateHost('::ffff:808:808')).toBe(false);
    expect(isPrivateHost('2001:4860:4860::8888')).toBe(false);
  });

  it('does not mistake ordinary hostnames for numeric literals', () => {
    expect(isPrivateHost('123movies.example')).toBe(false);
    expect(isPrivateHost('10.example.com')).toBe(false);
    expect(isPrivateHost('0x7f.example.com')).toBe(false);
  });

  it('flags a private IPv4 spelled with dots into a wildcard DNS name', () => {
    expect(isPrivateHost('192.168.1.1.nip.io')).toBe(true);
    expect(isPrivateHost('127.0.0.1.sslip.io')).toBe(true);
    expect(isPrivateHost('app.10.0.0.1.nip.io')).toBe(true);
    expect(isPrivateHost('169.254.169.254.wildcard.example')).toBe(true);
    expect(isPrivateHost('127.0.0.1.nip.io.')).toBe(true);
  });

  it('flags a private IPv4 spelled with dashes into one label', () => {
    expect(isPrivateHost('192-168-1-1.sslip.io')).toBe(true);
    expect(isPrivateHost('10-0-0-1.nip.io')).toBe(true);
    expect(isPrivateHost('app-172-16-0-1.nip.io')).toBe(true);
    expect(isPrivateHost('127-0-0-1-app.sslip.io')).toBe(true);
    expect(isPrivateHost('www.192-168-0-1.sslip.io')).toBe(true);
  });

  it('still allows a public IPv4 spelled into a wildcard DNS name', () => {
    expect(isPrivateHost('8.8.8.8.nip.io')).toBe(false);
    expect(isPrivateHost('ec2-54-12-34-56.compute-1.amazonaws.com')).toBe(
      false,
    );
    expect(isPrivateHost('release-1-2-3.example.com')).toBe(false);
    expect(isPrivateHost('300.168.1.1.nip.io')).toBe(false);
  });

  it('flags the public names that resolve to loopback, subdomains included', () => {
    expect(isPrivateHost('localtest.me')).toBe(true);
    expect(isPrivateHost('admin.localtest.me')).toBe(true);
    expect(isPrivateHost('lvh.me')).toBe(true);
    expect(isPrivateHost('app.lvh.me')).toBe(true);
    expect(isPrivateHost('a.b.localhost')).toBe(true);
    expect(isPrivateHost('notlvh.me')).toBe(false);
    expect(isPrivateHost('localtest.me.example.com')).toBe(false);
  });

  it('flags a private IPv4 behind the NAT64 prefix', () => {
    expect(isPrivateHost('64:ff9b::7f00:1')).toBe(true);
    expect(isPrivateHost('[64:ff9b::a00:1]')).toBe(true);
    expect(isPrivateHost('64:ff9b::c0a8:101')).toBe(true);
    expect(isPrivateHost('64:ff9b::808:808')).toBe(false);
  });

  it('flags a private IPv4 in an IPv4-compatible IPv6 literal', () => {
    expect(isPrivateHost('::7f00:1')).toBe(true);
    expect(isPrivateHost('::a00:1')).toBe(true);
    expect(isPrivateHost('::808:808')).toBe(false);
  });
});

describe('assertPublicHttpUrl — names and literals the URL parser rewrites', () => {
  it('refuses a NAT64 literal after the parser compresses it to hex', () => {
    expect(() => assertPublicHttpUrl('http://[64:ff9b::127.0.0.1]/')).toThrow(
      /private-range/,
    );
    expect(() => assertPublicHttpUrl('http://[::ffff:10.0.0.1]/')).toThrow(
      /private-range/,
    );
  });

  it('refuses wildcard DNS and loopback names in a url', () => {
    expect(() => assertPublicHttpUrl('http://10.0.0.1.nip.io/')).toThrow(
      /private-range/,
    );
    expect(() =>
      assertPublicHttpUrl('https://192-168-1-1.sslip.io:8443/admin'),
    ).toThrow(/private-range/);
    expect(() => assertPublicHttpUrl('http://lvh.me:3000/')).toThrow(
      /private-range/,
    );
  });
});

describe('assertPublicHttpUrl', () => {
  it('returns the host for a public http(s) url', () => {
    expect(assertPublicHttpUrl('https://example.com/a')).toBe('example.com');
  });

  it('throws on a non-http scheme', () => {
    expect(() => assertPublicHttpUrl('file:///etc/passwd')).toThrow();
  });

  it('throws on a private host', () => {
    expect(() => assertPublicHttpUrl('http://192.168.1.1/')).toThrow();
    expect(() => assertPublicHttpUrl('http://127.0.0.1:9000/')).toThrow();
    expect(() => assertPublicHttpUrl('http://localhost/')).toThrow();
  });

  it('throws on a malformed url', () => {
    expect(() => assertPublicHttpUrl('http://')).toThrow();
  });
});

describe('assertPublicHttpUrl — hosts the runtime URL leaves un-mapped', () => {
  it('rejects a host that folds to loopback under compatibility mapping', () => {
    expect(() => assertPublicHttpUrl('http://ⓛⓞⓒⓐⓛⓗⓞⓢⓣ/')).toThrow();
    expect(() => assertPublicHttpUrl('http://ｌｏｃａｌｈｏｓｔ/')).toThrow();
    expect(() => assertPublicHttpUrl('http://１２７.０.０.１/')).toThrow();
  });

  // Whether the runtime's URL maps the host to punycode differs (Node and the
  // URL polyfill do, a bare Hermes URL may not); either way nothing outside
  // ASCII may come back as a host to fetch.
  it('never lets a host outside ASCII through', () => {
    let returned: string | undefined;
    try {
      returned = assertPublicHttpUrl('http://bücher.example/');
    } catch (error) {
      expect(String(error)).toMatch(/non-ASCII/);
      return;
    }
    expect([...returned].every(char => char.charCodeAt(0) < 0x80)).toBe(true);
  });

  it('accepts the punycode form of the same host', () => {
    expect(assertPublicHttpUrl('http://xn--bcher-kva.example/')).toBe(
      'xn--bcher-kva.example',
    );
  });
});

class RedirectingXhr {
  static responseURL = '';
  static delivered = false;

  readyState = 0;
  status = 0;
  statusText = 'OK';
  response: ArrayBuffer | null = null;
  responseType = '';
  responseURL = '';
  aborted = false;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onprogress: ((event: { loaded: number }) => void) | null = null;
  onreadystatechange: (() => void) | null = null;

  open() {}
  setRequestHeader() {}
  getResponseHeader(): string | null {
    return null;
  }
  abort() {
    this.aborted = true;
  }
  send() {
    this.readyState = 2;
    this.responseURL = RedirectingXhr.responseURL;
    this.onreadystatechange?.();
    if (this.aborted) {
      return;
    }
    RedirectingXhr.delivered = true;
    this.status = 200;
    this.response = new TextEncoder().encode('<html>secret</html>')
      .buffer as ArrayBuffer;
    this.onload?.();
  }
}

describe('fetchTextWithLimit — a redirect into a private range', () => {
  const originalXhr = (globalThis as unknown as { XMLHttpRequest: unknown })
    .XMLHttpRequest;

  beforeEach(() => {
    RedirectingXhr.delivered = false;
    (globalThis as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest =
      RedirectingXhr;
  });

  afterEach(() => {
    (globalThis as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest =
      originalXhr;
  });

  it('is refused when the headers arrive, before any body is read', async () => {
    RedirectingXhr.responseURL = 'http://192.168.1.1/admin';
    await expect(
      fetchTextWithLimit('https://example.com/go', { timeoutMs: 1000 }),
    ).rejects.toThrow(/Refusing redirect to private url/);
    expect(RedirectingXhr.delivered).toBe(false);
  });

  it('follows a redirect that stays public', async () => {
    RedirectingXhr.responseURL = 'https://example.org/landing';
    await expect(
      fetchTextWithLimit('https://example.com/go', { timeoutMs: 1000 }),
    ).resolves.toContain('secret');
  });
});

class EncodingXhr {
  static requestHeaders: Record<string, string> = {};
  static contentEncoding: string | null = null;
  static delivered = false;

  readyState = 0;
  status = 0;
  statusText = 'OK';
  response: ArrayBuffer | null = null;
  responseType = '';
  responseURL = '';
  aborted = false;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onprogress: ((event: { loaded: number }) => void) | null = null;
  onreadystatechange: (() => void) | null = null;

  open() {}
  setRequestHeader(name: string, value: string) {
    EncodingXhr.requestHeaders[name.toLowerCase()] = value;
  }
  getResponseHeader(name: string): string | null {
    return name.toLowerCase() === 'content-encoding'
      ? EncodingXhr.contentEncoding
      : null;
  }
  abort() {
    this.aborted = true;
  }
  send() {
    this.readyState = 2;
    this.onreadystatechange?.();
    if (this.aborted) {
      return;
    }
    EncodingXhr.delivered = true;
    this.status = 200;
    this.response = new TextEncoder().encode('<html>page</html>')
      .buffer as ArrayBuffer;
    this.onload?.();
  }
}

describe('fetchTextWithLimit — the body is read as sent, never inflated', () => {
  const originalXhr = (globalThis as unknown as { XMLHttpRequest: unknown })
    .XMLHttpRequest;

  beforeEach(() => {
    EncodingXhr.requestHeaders = {};
    EncodingXhr.contentEncoding = null;
    EncodingXhr.delivered = false;
    (globalThis as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest =
      EncodingXhr;
  });

  afterEach(() => {
    (globalThis as unknown as { XMLHttpRequest: unknown }).XMLHttpRequest =
      originalXhr;
  });

  it('asks for the identity encoding next to the caller’s headers', async () => {
    await fetchTextWithLimit('https://example.com/a', {
      timeoutMs: 1000,
      headers: { Accept: 'text/html' },
    });
    expect(EncodingXhr.requestHeaders).toEqual({
      accept: 'text/html',
      'accept-encoding': 'identity',
    });
  });

  it('refuses a body that comes back compressed anyway on Android, before reading it', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    EncodingXhr.contentEncoding = 'gzip';
    await expect(
      fetchTextWithLimit('https://example.com/a', { timeoutMs: 1000 }),
    ).rejects.toThrow(/Unsupported content encoding: gzip/);
    expect(EncodingXhr.delivered).toBe(false);
    jest.restoreAllMocks();
  });

  it('reads a compressed body on iOS, which inflates it within the caps', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    EncodingXhr.contentEncoding = 'gzip';
    await expect(
      fetchTextWithLimit('https://example.com/a', { timeoutMs: 1000 }),
    ).resolves.toContain('page');
    jest.restoreAllMocks();
  });

  it('reads a body that names identity as its encoding', async () => {
    EncodingXhr.contentEncoding = ' Identity ';
    await expect(
      fetchTextWithLimit('https://example.com/a', { timeoutMs: 1000 }),
    ).resolves.toContain('page');
  });
});
