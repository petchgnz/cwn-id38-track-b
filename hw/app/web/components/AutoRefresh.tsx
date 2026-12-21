'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export function AutoRefresh({
  intervalMs = 2000,
  pauseSelector,
}: {
  intervalMs?: number;
  pauseSelector?: string;
}) {
  const router = useRouter();

  useEffect(() => {
    const id = setInterval(() => {
      if (pauseSelector && document.querySelector(pauseSelector)) return;
      router.refresh();
    }, intervalMs);
    return () => clearInterval(id);
  }, [router, intervalMs, pauseSelector]);

  return null;
}
