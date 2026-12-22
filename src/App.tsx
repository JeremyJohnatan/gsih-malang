import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Lock } from 'lucide-react';
import type {
  BookingRecord,
  PublicBookingSlot,
  PublicHubSettings,
  RoomType,
} from './types/booking.ts';
import {
  FALLBACK_HOLIDAYS,
  getDayOperationalInfo,
  type HolidayCalendar,
  toDateKey,
} from './utils/calendar.ts';
import { TopNav, type AppSection } from './components/TopNav.tsx';
import { HeroSection } from './components/HeroSection.tsx';
import { WalkInSection } from './components/WalkInSection.tsx';
import { CalendarAvailability } from './components/CalendarAvailability.tsx';
import { RoomShowcase } from './components/RoomShowcase.tsx';
import { BookingForm } from './components/BookingForm.tsx';
import { ConfirmationModal } from './components/ConfirmationModal.tsx';
import { PengelolaPanel } from './components/PengelolaPanel.tsx';

const isMaintenanceMode = import.meta.env.VITE_MAINTENANCE_MODE === 'true';

function getInitialOperationalDate(
  holidays: HolidayCalendar = FALLBACK_HOLIDAYS,
  operationalHolidayOverrides: readonly string[] = [],
): string {
  const cursor = new Date();
  for (let i = 0; i < 14; i += 1) {
    const key = toDateKey(cursor);
    if (
      getDayOperationalInfo(key, holidays, operationalHolidayOverrides)
        .isOperational
    ) {
      return key;
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return toDateKey(new Date());
}

export default function App() {
  const [activeSection, setActiveSection] = useState<AppSection>('jadwal');
  const [slots, setSlots] = useState<PublicBookingSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [holidays, setHolidays] =
    useState<HolidayCalendar>(FALLBACK_HOLIDAYS);
  const [operationalHolidayOverrides, setOperationalHolidayOverrides] =
    useState<string[]>([]);
  const [holidayCalendarSource, setHolidayCalendarSource] = useState<
    'loading' | 'google' | 'fallback'
  >('loading');
  const [hubSettings, setHubSettings] = useState<PublicHubSettings>({
    whatsappNumber: '6285113791454',
    googleFormUrl: '',
    autoResponseTemplate:
      'Halo {nama_penyewa}, pengajuan peminjaman {ruangan} di Garuda Spark Malang untuk kegiatan "{nama_acara}" ({kode_booking}) pada {tanggal} pukul {jam} telah kami terima dan setujui. Selanjutnya silahkan Anda & Tim membaca SOP pada link berikut: s.id/panduanpengguna untuk kenyamanan bersama. Terima kasih, sampai bertemu di Garuda Spark Malang!',
  });

  const [selectedDate, setSelectedDate] = useState<string>(getInitialOperationalDate);
  const [bookingPreset, setBookingPreset] = useState<{
    date: string;
    room: RoomType;
    startTime: string;
    endTime: string;
  } | null>(() => ({
    date: getInitialOperationalDate(),
    room: 'Komunal Area',
    startTime: '09:00',
    endTime: '12:00',
  }));
  const [confirmedBooking, setConfirmedBooking] = useState<BookingRecord | null>(null);
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [pengelolaOpen, setPengelolaOpen] = useState(false);
  const [bookingRefreshKey, setBookingRefreshKey] = useState(0);

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch('/api/public/overview', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        slots?: PublicBookingSlot[];
        holidays?: HolidayCalendar;
        holidayCalendarSource?: 'google' | 'fallback';
        operationalHolidayOverrides?: string[];
        settings?: PublicHubSettings;
      };
      if (data.slots) setSlots(data.slots);
      if (data.holidays) setHolidays(data.holidays);
      setOperationalHolidayOverrides(data.operationalHolidayOverrides || []);
      setHolidayCalendarSource(data.holidayCalendarSource || 'fallback');
      if (data.settings) setHubSettings(data.settings);
    } catch (error) {
      console.error('Gagal memuat kalender tanggal merah.', error);
      setHolidayCalendarSource('fallback');
    } finally {
      setLoadingSlots(false);
    }
  }, []);

  useEffect(() => {
    if (isMaintenanceMode) return;
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (isMaintenanceMode) {
      document.title = 'Sedang Dalam Perbaikan | GSIH Malang';
    }
  }, []);

  function scrollToSection(section: AppSection) {
    setActiveSection(section);
    const el = document.getElementById(section);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function handleBookSlot(preset: {
    date: string;
    room: RoomType;
    startTime: string;
    endTime: string;
  }) {
    setBookingPreset({ ...preset });
    scrollToSection('booking');
  }

  function handleSelectRoom(room: RoomType) {
    setBookingPreset({
      date: getDayOperationalInfo(
        selectedDate,
        holidays,
        operationalHolidayOverrides,
      ).isOperational
        ? selectedDate
        : getInitialOperationalDate(holidays, operationalHolidayOverrides),
      room,
      startTime: '09:00',
      endTime: '12:00',
    });
    scrollToSection('booking');
  }

  function handleBookingSuccess(booking: BookingRecord) {
    setConfirmedBooking(booking);
    setSelectedDate(booking.startDate);
    setBookingRefreshKey((prev) => prev + 1);
    loadOverview();
  }

  if (isMaintenanceMode) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12 text-slate-900">
        <section className="w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm sm:p-12">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-sky-50 text-[#006DB0]">
            <CalendarClock className="h-8 w-8" aria-hidden="true" />
          </div>
          <p className="mt-6 text-sm font-bold uppercase tracking-[0.16em] text-[#006DB0]">
            GSIH Malang
          </p>
          <h1 className="mt-3 text-3xl font-bold sm:text-4xl">
            Website sedang dalam perbaikan
          </h1>
          <p className="mt-4 text-sm leading-6 text-slate-600 sm:text-base">
            Kami sedang melakukan pemeliharaan agar layanan kembali berjalan
            dengan baik. Mohon tunggu sebentar dan coba kembali nanti.
          </p>
        </section>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-16 md:pb-0">
      <TopNav
        activeSection={activeSection}
        onNavigate={scrollToSection}
        onOpenWalkIn={() => setWalkInOpen(true)}
      />

      <main>
        <HeroSection onCheckSchedule={() => scrollToSection('jadwal')} />

        <WalkInSection
          modalOpen={walkInOpen}
          onOpenModal={() => setWalkInOpen(true)}
          onCloseModal={() => setWalkInOpen(false)}
        />

        <CalendarAvailability
          slots={slots}
          loading={loadingSlots}
          holidays={holidays}
          operationalHolidayOverrides={operationalHolidayOverrides}
          holidayCalendarSource={holidayCalendarSource}
          whatsappNumber={hubSettings.whatsappNumber}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          onBookSlot={handleBookSlot}
        />

        <RoomShowcase onSelectRoomForBooking={handleSelectRoom} />

        <BookingForm
          slots={slots}
          holidays={holidays}
          operationalHolidayOverrides={operationalHolidayOverrides}
          whatsappNumber={hubSettings.whatsappNumber}
          googleFormUrl={hubSettings.googleFormUrl}
          preset={bookingPreset}
          onSuccess={handleBookingSuccess}
        />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-6 sm:px-6 sm:flex-row sm:items-start sm:justify-between text-xs text-slate-500">
          <p className="font-semibold text-slate-700">
            Calendar Innovation Hub GSIH · Garuda Spark Innovation Hub Malang
          </p>
          <div className="flex flex-col items-start sm:items-end gap-2">
            <p>
              Operasional Senin–Jumat 09:00–18:00 WIB · Malang Creative Center
            </p>
            <button
              type="button"
              onClick={() => setPengelolaOpen(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900"
            >
              <Lock className="h-3.5 w-3.5 text-slate-400" />
              <span>Panel Pengelola GSIH Malang</span>
            </button>
          </div>
        </div>
      </footer>

      <PengelolaPanel
        isOpen={pengelolaOpen}
        holidays={holidays}
        operationalHolidayOverrides={operationalHolidayOverrides}
        refreshTrigger={bookingRefreshKey}
        onClose={() => setPengelolaOpen(false)}
        onBookingsChanged={loadOverview}
        onSettingsChanged={loadOverview}
        onJumpToCalendarDate={(dateStr) => {
          setSelectedDate(dateStr);
          setPengelolaOpen(false);
          setTimeout(() => scrollToSection('jadwal'), 120);
        }}
      />

      <ConfirmationModal
        booking={confirmedBooking}
        whatsappNumber={hubSettings.whatsappNumber}
        autoResponseTemplate={hubSettings.autoResponseTemplate}
        onClose={() => setConfirmedBooking(null)}
        onBackToCalendar={() => {
          setConfirmedBooking(null);
          scrollToSection('jadwal');
        }}
      />
    </div>
  );
}
