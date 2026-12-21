import { handleOverride } from '@/lib/override-handler';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request) {
  return handleOverride(req);
}
