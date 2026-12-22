import React from 'react';

export function BuildStamp() {
  const tag = process.env.STUDENT_TAG || 'hw-38b-efupa7';
  const mode = process.env.AI_MODE || 'mock';
  const commit = (process.env.GIT_COMMIT || process.env.GIT_SHA || '').trim().slice(0, 7) || 'dev';
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const vast = mode === 'gpu' ? (process.env.VAST_INSTANCE_ID || process.env.CONTAINER_ID || 'unknown') : '';
  const parts = [tag, mode, commit, `${now} UTC`];
  if (mode === 'gpu') parts.push(`vast:${vast}`);

  return (
    <footer className="fixed inset-x-0 bottom-0 z-50 border-t border-slate-200 bg-white/95 py-2 text-center text-xs text-slate-600">
      <span
        data-testid="build-stamp"
        data-student-tag={tag}
        data-ai-mode={mode}
        data-commit={commit}
        data-time-utc={now}
        {...(mode === 'gpu' ? { 'data-vast-instance-id': vast } : {})}
        className="font-mono"
      >
        {parts.join(' · ')}
      </span>
    </footer>
  );
}
