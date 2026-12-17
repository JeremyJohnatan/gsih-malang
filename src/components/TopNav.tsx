import React from 'react';
import { Building2, CalendarDays, ClipboardEdit, QrCode } from 'lucide-react';

export type AppSection = 'jadwal' | 'ruangan' | 'booking';

interface TopNavProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  onOpenWalkIn: () => void;
}

export function TopNav({ activeSection, onNavigate, onOpenWalkIn }: TopNavProps) {
  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:h-20 sm:px-6">
          <a
            href="#jadwal"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('jadwal');
            }}
            className="inline-flex items-center shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00ADE5] rounded"
          >
            <img
              src="/assets/aistudio/MLG_1bc56238.webp"
              alt="Logo Garuda Spark Innovation Hub Malang"
              referrerPolicy="no-referrer"
              className="h-14 w-auto sm:h-16 lg:h-[72px] object-contain"
            />
          </a>

          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <button
              type="button"
              onClick={() => onNavigate('jadwal')}
              className={`whitespace-nowrap shrink-0 py-1.5 transition-colors hover:text-[#006DB0] ${
                activeSection === 'jadwal'
                  ? 'text-[#006DB0] underline decoration-2 underline-offset-8'
                  : ''
              }`}
            >
              Ketersediaan Ruangan
            </button>
            <button
              type="button"
              onClick={() => onNavigate('ruangan')}
              className={`whitespace-nowrap shrink-0 py-1.5 transition-colors hover:text-[#006DB0] ${
                activeSection === 'ruangan'
                  ? 'text-[#006DB0] underline decoration-2 underline-offset-8'
                  : ''
              }`}
            >
              Foto Ruangan
            </button>
            <button
              type="button"
              onClick={onOpenWalkIn}
              className="whitespace-nowrap shrink-0 py-1.5 transition-colors hover:text-[#006DB0]"
            >
              Check-in Coworking
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('booking')}
              className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-[#006DB0] px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-[#00588F] active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00ADE5]"
            >
              Booking Space
            </button>
          </div>
        </div>
      </header>

      <nav
        aria-label="Navigasi seluler"
        className="fixed bottom-0 left-0 right-0 z-40 grid h-14 grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden"
      >
        <button
          type="button"
          onClick={() => onNavigate('jadwal')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
            activeSection === 'jadwal' ? 'text-[#006DB0]' : 'text-slate-500'
          }`}
        >
          <CalendarDays className="h-5 w-5" />
          <span className="whitespace-nowrap">Jadwal</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('ruangan')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
            activeSection === 'ruangan' ? 'text-[#006DB0]' : 'text-slate-500'
          }`}
        >
          <Building2 className="h-5 w-5" />
          <span className="whitespace-nowrap">Ruangan</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('booking')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
            activeSection === 'booking' ? 'text-[#006DB0]' : 'text-slate-500'
          }`}
        >
          <ClipboardEdit className="h-5 w-5" />
          <span className="whitespace-nowrap">Booking</span>
        </button>
        <button
          type="button"
          onClick={onOpenWalkIn}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:text-[#006DB0]"
        >
          <QrCode className="h-5 w-5" />
          <span className="whitespace-nowrap">Walk-In</span>
        </button>
      </nav>
    </>
  );
}
