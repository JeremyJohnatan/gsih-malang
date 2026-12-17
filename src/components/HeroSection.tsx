import React from 'react';
import { ArrowRight, Clock, MapPin } from 'lucide-react';

interface HeroSectionProps {
  onCheckSchedule: () => void;
}

export function HeroSection({ onCheckSchedule }: HeroSectionProps) {
  return (
    <section className="gsih-gradient text-white">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12 lg:py-14">
        <div className="grid items-stretch gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7 flex flex-col justify-center">
            <h1 className="font-display text-3xl font-bold leading-[1.12] tracking-tight text-white sm:text-4xl lg:text-5xl text-balance">
              Cek Ketersediaan &amp;{' '}
              <span className="text-[#ECBC1E]">Booking Ruangan</span> GSIH Malang
            </h1>
            <p className="mt-4 max-w-2xl text-sm sm:text-base leading-relaxed text-sky-50">
              Lihat ketersediaan ruangan &amp; ajukan rencana kegiatan dengan
              booking secara mandiri
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onCheckSchedule}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#ECBC1E] px-5 py-3 text-sm font-bold text-slate-900 shadow-sm transition-colors hover:bg-[#f2ca43] active:scale-[0.98] whitespace-nowrap shrink-0"
              >
                <span>Lihat Kalendar Event</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-center rounded-2xl border border-white/20 bg-slate-950/20 p-5 sm:p-6 backdrop-blur-sm">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-[#ECBC1E]">
                <Clock className="h-4 w-4 shrink-0" />
                <span>Jam Operasional Garuda Spark Malang</span>
              </div>

              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex items-center justify-between gap-4 border-b border-white/15 pb-3">
                  <dt className="text-sky-100">Senin – Jumat</dt>
                  <dd className="font-mono font-semibold text-white tabular-nums">
                    09:00 – 18:00 WIB
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 pt-1">
                  <dt className="text-sky-100">Sabtu, Minggu &amp; Tanggal Merah</dt>
                  <dd className="font-semibold text-[#ECBC1E]">Libur</dd>
                </div>
              </dl>

              <div className="mt-4 flex items-start gap-2 border-t border-white/15 pt-3.5 text-xs leading-relaxed text-sky-50">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#ECBC1E]" />
                <div>
                  <p className="font-semibold text-white">
                    Garuda Spark Innovation Hub Malang, MCC Lantai 3
                  </p>
                  <p className="text-sky-100/90">
                    Jl. Ahmad Yani No.53, Blimbing, Kec. Blimbing, Kota Malang, Jawa Timur 65118
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
