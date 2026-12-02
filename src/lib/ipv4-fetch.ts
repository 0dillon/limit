import 'server-only';
import https from 'node:https';

export type Ipv4HttpOptions = {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
};

/**
 * Issues an HTTPS request forced to IPv4 (family: 4), bypassing Windows dual-stack
 * AAAA/undici DNS timeouts (EAI_AGAIN) while working identically on Vercel Linux.
 */
export function ipv4HttpsRequest(
  urlString: string,
  options: Ipv4HttpOptions = {}
): Promise<{ status: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const bodyBuf =
      options.body === undefined
        ? undefined
        : Buffer.isBuffer(options.body)
          ? options.body
          : Buffer.from(options.body, 'utf8');

    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (bodyBuf && !headers['Content-Length'] && !headers['content-length']) {
      headers['Content-Length'] = String(bodyBuf.byteLength);
    }

    const req = https.request(
      url,
      {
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
