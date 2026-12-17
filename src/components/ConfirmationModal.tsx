import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  MessageCircle,
  X,
} from 'lucide-react';
import type { BookingRecord } from '../types/booking.ts';
import {
  buildAutoResponseMessage,
  buildBookingWhatsAppMessage,
  formatIndonesianDate,
  normalizePhoneForWhatsApp,
} from '../utils/calendar.ts';

interface ConfirmationModalProps {
  booking: BookingRecord | null;
  whatsappNumber: string;
  autoResponseTemplate: string;
  onClose: () => void;
  onBackToCalendar: () => void;
}

export function ConfirmationModal({
  booking,
  whatsappNumber,
  autoResponseTemplate,
  onClose,
  onBackToCalendar,
}: ConfirmationModalProps) {
  const [copied, setCopied] = useState(false);

  if (!booking) return null;

  const waMessage = buildBookingWhatsAppMessage(booking);
  const waUrl = `https://wa.me/${normalizePhoneForWhatsApp(whatsappNumber)}?text=${encodeURIComponent(waMessage)}`;
  const autoResponsePreview = buildAutoResponseMessage(
    booking,
    autoResponseTemplate,
  );

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(waMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in strict contexts
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="max-h-[92vh] w-full sm:max-w-xl overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 sm:p-7 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <p className="font-mono text-xs font-semibold text-[#006DB0] tabular-nums">
                {booking.bookingCode}
              </p>
              <h3
                id="confirm-modal-title"
                className="font-display text-xl font-bold text-slate-900"
              >
                Konfirmasi Pengajuan Penyewaan
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela konfirmasi"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <p className="text-sm text-slate-700 leading-relaxed">
            Data pengajuan Anda telah tercatat di kalender dan spreadsheet Hub. Langkah terakhir: klik tombol WhatsApp di bawah agar pengelola segera mempelajari dan mengonfirmasi permohonan Anda.
          </p>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
            <div>
              <dt className="text-slate-500">Nama Penyewa</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">
                {booking.renterName}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Asal Instansi / Komunitas</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">
                {booking.organizationName}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Nama Acara</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">
                {booking.eventName}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Ruangan &amp; Layout</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">
                {booking.room}
                {booking.layout ? ` · ${booking.layout}` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Tanggal</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">
                {formatIndonesianDate(booking.startDate)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Jam Pelaksanaan</dt>
              <dd className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                {booking.startTime} – {booking.endTime} WIB
              </dd>
            </div>
          </dl>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Preview Pesan WhatsApp ke Pengelola
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#006DB0] hover:underline"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="text-emerald-700">Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Salin Wording</span>
                  </>
                )}
              </button>
            </div>
            <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3 font-sans text-xs text-slate-700 leading-relaxed">
              {waMessage}
            </pre>
          </div>

          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
            <p className="text-xs font-bold text-[#006DB0]">
              Estimasi Auto-Respon Pengelola GSIH
            </p>
            <p className="mt-1 text-xs text-slate-700 leading-relaxed">
              “{autoResponsePreview}”
            </p>
          </div>

          <div className="pt-2 flex flex-col gap-2.5">
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full border-2 border-slate-900 bg-[#6CC24A] px-5 py-3 text-sm font-bold text-white shadow-sm transition-transform hover:bg-[#5eb33d] active:scale-[0.98]"
            >
              <MessageCircle className="h-5 w-5 fill-current" />
              <span>Sudah Isi Form? Kirim Konfirmasi ke WA</span>
            </a>

            <button
              type="button"
              onClick={onBackToCalendar}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Kembali ke Kalender Jadwal</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
