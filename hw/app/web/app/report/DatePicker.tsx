'use client';

import { useRouter } from 'next/navigation';

export function DatePicker({ date }: { date: string }) {
  const router = useRouter();
  return (
    <input
      data-testid="report-date"
      type="date"
      value={date}
      onChange={(e) => {
        const v = e.target.value;
        if (v) router.push(`/report?date=${encodeURIComponent(v)}`);
      }}
      className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono focus:border-violet-500 focus:outline-none"
    />
  );
}
