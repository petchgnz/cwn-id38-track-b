import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { query } from '@/lib/db';
import { SESSION_COOKIE, userFromToken } from '@/lib/auth';
import { canAccessPage } from '@/lib/access';
import { AppHeader } from '@/components/AppHeader';
import { BuildStamp } from '@/components/BuildStamp';
import { SubmitForm } from './SubmitForm';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function SubmitPage() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  const user = token ? await userFromToken(query, token).catch(() => null) : null;
  if (!user || !canAccessPage(user, '/submit') || !user.unit) redirect('/login');

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader user={user} active="/submit" />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">
        <h1 className="mb-4 text-2xl font-bold">ส่งรูปสินค้าเพื่อตรวจ</h1>
        <SubmitForm unit={user.unit} />
      </main>
      <BuildStamp />
    </div>
  );
}
