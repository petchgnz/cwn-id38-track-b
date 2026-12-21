'use client';

import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';

export function SubmitForm({ unit }: { unit: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileCount, setFileCount] = useState(0);
  const [urgent, setUrgent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState<{ count: number; urgent: boolean; batchId: string } | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setSuccess(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      const files = inputRef.current?.files;
      if (files) {
        for (let i = 0; i < files.length; i++) {
          formData.append('files', files[i]);
        }
      }
      if (urgent) {
        formData.append('urgent', 'true');
      }

      const res = await fetch('/api/batches', {
        method: 'POST',
        body: formData,
      });

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        count?: number;
        batch_id?: string;
        retry_after?: number;
      };

      if (!res.ok) {
        const retryAfter = res.headers.get('Retry-After');
        const msg = data.error || `ส่งงานไม่สำเร็จ (HTTP ${res.status})`;
        setError(retryAfter && !msg.includes(retryAfter) ? `${msg} (Retry-After: ${retryAfter}s)` : msg);
        return;
      }

      setSuccess({
        count: data.count ?? fileCount,
        urgent,
        batchId: data.batch_id ?? '',
      });
      if (inputRef.current) inputRef.current.value = '';
      setFileCount(0);
      setUrgent(false);
    } catch {
      setError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <h2 className="text-lg font-semibold">ส่งชุดรูปสินค้า · ร้าน {unit}</h2>
        <p className="mt-1 text-sm text-slate-500">
          รองรับภาพ JPG / PNG ไม่เกิน 5 MB ต่อไฟล์ · ชุดปกติ 1–30 ไฟล์ · ชุดด่วน 1–5 ไฟล์
        </p>
      </div>

      <label className="block text-sm">
        <span className="mb-1.5 block font-medium text-slate-700">เลือกไฟล์รูปภาพ</span>
        <input
          ref={inputRef}
          data-testid="submit-files"
          name="files"
          type="file"
          multiple
          accept="image/jpeg,image/png,.jpg,.jpeg,.png"
          onChange={(e) => {
            setFileCount(e.target.files?.length ?? 0);
            setError('');
          }}
          className="block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm file:mr-4 file:rounded-md file:border-0 file:bg-violet-50 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-violet-700 hover:file:bg-violet-100"
        />
        <span className="mt-1 block text-xs text-slate-500">เลือกแล้ว {fileCount} ไฟล์</span>
      </label>

      <label className="flex items-center gap-2 text-sm">
        <input
          data-testid="submit-urgent"
          name="urgent"
          type="checkbox"
          checked={urgent}
          onChange={(e) => setUrgent(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-violet-600 focus:ring-violet-500"
        />
        <span className="font-medium text-slate-700">งานด่วน (สูงสุด 5 ไฟล์ต่อชุด · แซงคิว 4:1)</span>
      </label>

      {error ? (
        <p data-testid="submit-error" role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {error}
        </p>
      ) : null}

      {success ? (
        <div
          data-testid="submit-success"
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
        >
          <span>
            รับชุดงานแล้ว {success.count} รายการ ({success.urgent ? 'ด่วน' : 'ปกติ'})
          </span>
          <Link href="/results" className="font-semibold underline hover:text-emerald-950">
            ไปดูผลการตรวจ →
          </Link>
        </div>
      ) : null}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          data-testid="submit-send"
          disabled={submitting}
          className="rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-700 disabled:opacity-60"
        >
          {submitting ? 'กำลังส่ง…' : 'ส่งตรวจ'}
        </button>
        <Link href="/results" className="text-sm text-slate-600 hover:underline">
          ดูรายการที่ส่งแล้ว
        </Link>
      </div>
    </form>
  );
}
