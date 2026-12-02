import 'server-only';
import dns from 'node:dns';
import https from 'node:https';

export type Ipv4HttpOptions = {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
};

const publicResolver = new dns.Resolver();
publicResolver.setServers(['8.8.8.8', '1.1.1.1']);

const dnsCache = new Map<string, { ip: string; expiresAt: number }>();

function resolveIpv4ViaPublicDns(hostname: string): Promise<string | null> {
  const cached = dnsCache.get(hostname);
  if (cached && cached.expiresAt > Date.now()) {
    return Promise.resolve(cached.ip);
  }
  return new Promise((resolve) => {
    publicResolver.resolve4(hostname, (err, addresses) => {
      const ip = !err && addresses && addresses[0] ? addresses[0] : null;
      if (ip) {
        dnsCache.set(hostname, { ip, expiresAt: Date.now() + 5 * 60_000 });
      }
      resolve(ip);
    });
  });
}

function sendHttpsRequest(
  url: URL,
  connectHost: string | undefined,
  options: Ipv4HttpOptions
): Promise<{ status: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const bodyBuf =
      options.body === undefined
        ? undefined
        : Buffer.isBuffer(options.body)
          ? options.body
          : Buffer.from(options.body, 'utf8');

    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (connectHost && !headers.Host && !headers.host) {
      headers.Host = url.host;
    }
    if (bodyBuf && !headers['Content-Length'] && !headers['content-length']) {
      headers['Content-Length'] = String(bodyBuf.byteLength);
    }

    const req = https.request(
      {
        protocol: url.protocol,
        hostname: connectHost || url.hostname,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        servername: url.hostname,
        method: options.method ?? 'GET',
        family: 4,
        headers,
        timeout: options.timeoutMs ?? 12_000
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks)
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Request timeout (${options.timeoutMs ?? 12_000}ms)`));
    });
    req.on('error', reject);

    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

/**
 * Issues an IPv4 HTTPS request and falls back to 8.8.8.8 / 1.1.1.1 public DNS
 * (with TLS SNI) if the OS DNS resolver transiently throws EAI_AGAIN or ENOTFOUND.
 */
export async function ipv4HttpsRequest(
  urlString: string,
  options: Ipv4HttpOptions = {}
): Promise<{ status: number; body: Buffer }> {
  const url = new URL(urlString);
  const cachedIp = dnsCache.get(url.hostname);
  const initialHost = cachedIp && cachedIp.expiresAt > Date.now() ? cachedIp.ip : undefined;

  try {
    return await sendHttpsRequest(url, initialHost, options);
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'EAI_AGAIN' || code === 'ENOTFOUND' || initialHost) {
      dnsCache.delete(url.hostname);
      const fallbackIp = await resolveIpv4ViaPublicDns(url.hostname);
      if (fallbackIp) {
        return sendHttpsRequest(url, fallbackIp, options);
      }
    }
    throw err;
  }
}
