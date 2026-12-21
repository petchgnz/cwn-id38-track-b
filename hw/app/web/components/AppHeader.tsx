import Link from 'next/link';
import type { SessionUser } from '@/lib/auth';
import { canAccessPage } from '@/lib/access';

export function Logo({ size = 32 }: { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width={size} height={size} role="img" aria-label="ShopSnap">
      <defs>
        <linearGradient id="ss-bag" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7C3AED" />
          <stop offset="1" stopColor="#DB2777" />
        </linearGradient>
      </defs>
      <path d="M22 30 V18 a10 10 0 0 1 20 0 V30" fill="none" stroke="#6D28D9" strokeWidth="4" strokeLinecap="round" />
      <rect x="12" y="22" width="40" height="34" rx="6" fill="url(#ss-bag)" />
      <circle cx="30" cy="38" r="9" fill="#FCE7F3" />
      <circle cx="30" cy="38" r="5.5" fill="#7C3AED" />
      <circle cx="30" cy="38" r="2" fill="#FFFFFF" />
      <circle cx="27.5" cy="35.5" r="1" fill="#FFFFFF" opacity="0.8" />
      <g transform="translate(42 42) rotate(-20)">
        <path d="M0 0 H12 L18 6 L12 12 H0 Z" fill="#F472B6" stroke="#FFFFFF" strokeWidth="1.5" strokeLinejoin="round" />
        <circle cx="4" cy="6" r="1.8" fill="#FFFFFF" />
      </g>
    </svg>
  );
}

export function AppHeader({ user, active }: { user: SessionUser; active: '/submit' | '/results' | '/report' | '/telemetry' }) {
  const linkClass = (href: string) =>
    href === active
      ? 'rounded-md bg-violet-50 px-3 py-1.5 font-semibold text-violet-700'
      : 'rounded-md px-3 py-1.5 hover:bg-slate-100';

  const roleDesc =
    user.unit
      ? ` · ร้าน ${user.unit}`
      : user.role === 'reviewer'
        ? ' · ผู้ตรวจทาน (ทุกร้าน)'
        : ' · ผู้ดูแลระบบ';

  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-4 py-3">
        <Link href={active} className="flex items-center gap-2">
          <Logo />
          <span className="text-lg font-bold text-violet-700">ShopSnap</span>
        </Link>
        <nav className="flex gap-1 text-sm">
          {canAccessPage(user, '/submit') ? (
            <Link href="/submit" className={linkClass('/submit')}>
              ส่งงาน
            </Link>
          ) : null}
          {canAccessPage(user, '/results') ? (
            <Link href="/results" className={linkClass('/results')}>
              ผลการตรวจ
            </Link>
          ) : null}
          {canAccessPage(user, '/report') ? (
            <Link href="/report" className={linkClass('/report')}>
              รายงานรายวัน
            </Link>
          ) : null}
          {canAccessPage(user, '/telemetry') ? (
            <Link href="/telemetry" className={linkClass('/telemetry')}>
              สถานะระบบ
            </Link>
          ) : null}
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm text-slate-600">
          <span>
            {user.username}
            {roleDesc}
          </span>
          <form action="/api/auth/logout" method="post">
            <button type="submit" className="rounded-md border border-slate-300 px-3 py-1 hover:bg-slate-100">
              ออกจากระบบ
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}
