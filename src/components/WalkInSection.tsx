import React from 'react';
import { ExternalLink, Info, QrCode, X } from 'lucide-react';

interface WalkInSectionProps {
  modalOpen: boolean;
  onOpenModal: () => void;
  onCloseModal: () => void;
}

export function WalkInSection({
  modalOpen,
  onOpenModal,
  onCloseModal,
}: WalkInSectionProps) {
  return (
    <>
      <section
        aria-label="Informasi Walk-In Space"
        className="mx-auto max-w-7xl px-4 pt-6 sm:px-6"
      >
        <div className="flex flex-col gap-4 rounded-2xl border border-sky-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-5">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#006DB0]">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <p className="font-display text-base sm:text-lg font-bold text-slate-900 leading-snug">
                Khusus Anda yang butuh space untuk kerja atau ngerjain tugas?
              </p>
              <p className="mt-0.5 text-xs sm:text-sm text-slate-600">
                Ga perlu booking! Cukup walk-in dan cari seat yang tersedia
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenModal}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#006DB0] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#00588F] active:scale-[0.98] whitespace-nowrap shrink-0"
          >
            <QrCode className="h-4 w-4" />
            <span>Walk-in Disini!</span>
          </button>
        </div>
      </section>

      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="walkin-modal-title"
          onClick={onCloseModal}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[92vh] w-full sm:max-w-md overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3.5">
              <div>
                <p className="text-xs font-semibold text-[#006DB0]">
                  Garuda Spark Innovation Hub Malang
                </p>
                <h3
                  id="walkin-modal-title"
                  className="font-display text-xl font-bold text-slate-900"
                >
                  Check-In Walk-In Space
                </h3>
              </div>
              <button
                type="button"
                onClick={onCloseModal}
                aria-label="Tutup pop-up Walk-In"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 flex flex-col items-center text-center">
              <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
                <img
                  src="/assets/aistudio/qr-walkingsih_02bd4d63.webp"
                  alt="QR Code Walk-In Garuda Spark Innovation Hub Malang"
                  referrerPolicy="no-referrer"
                  className="h-56 w-56 sm:h-64 sm:w-64 object-contain"
                />
              </div>

              <p className="mt-4 text-xs text-slate-500">
                Scan QR di atas atau klik tautan berikut untuk melakukan Walk-In:
              </p>

              <a
                href="https://s.id/walkingsih"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#006DB0] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#00588F]"
              >
                <span>s.id/walkingsih</span>
                <ExternalLink className="h-4 w-4" />
              </a>

              <div className="mt-4 flex w-full items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-left text-xs text-amber-950">
                <Info className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
                <p className="font-medium leading-relaxed">
                  <strong>Note:</strong> tunjukkan bukti ke pengelola kalo Anda sudah WALKIN dan cari tempat yang tersedia ya!
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
