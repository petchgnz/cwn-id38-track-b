import { BuildStamp } from '@/components/BuildStamp';
import { Logo } from '@/components/AppHeader';
import { LoginForm } from './LoginForm';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="mb-6 flex flex-col items-center text-center">
            <Logo size={48} />
            <h1 className="mt-3 text-2xl font-bold text-violet-700">ShopSnap</h1>
            <p className="mt-1 text-sm text-slate-500">ระบบตรวจและติดป้ายรูปสินค้าอัตโนมัติ</p>
          </div>
          <LoginForm />
        </div>
      </main>
      <BuildStamp />
    </div>
  );
}
