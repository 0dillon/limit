import { getProviderReadiness } from '@/lib/call-providers';

export const runtime = 'nodejs';

export async function GET() {
  return Response.json(getProviderReadiness(), {
    headers: { 'Cache-Control': 'no-store' }
  });
}
