import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Lock,
  MessageCircle,
  Plus,
  Users,
} from 'lucide-react';
import type {
  PublicBookingSlot,
  RoomType,
} from '../types/booking.ts';
import {
  buildOutOfHoursWhatsAppUrl,
  findConflictingBookings,
  formatIndonesianDate,
  formatShortDate,
  getDayOperationalInfo,
  HOURLY_TIMELINE_SLOTS,
  INDONESIAN_MONTHS,
  type HolidayCalendar,
  toDateKey,
} from '../utils/calendar.ts';

interface CalendarAvailabilityProps {
  slots: PublicBookingSlot[];
  loading: boolean;
  holidays: HolidayCalendar;
  operationalHolidayOverrides: readonly string[];
  holidayCalendarSource: 'loading' | 'google' | 'fallback';
  whatsappNumber: string;
  selectedDate: string;
  onSelectDate: (dateStr: string) => void;
  onBookSlot: (preset: {
    date: string;
    room: RoomType;
    startTime: string;
    endTime: string;
  }) => void;
}

type RoomFilter = 'Semua' | 'Komunal Area' | 'Meeting Room';

const WEEKDAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function getMonthGridDays(year: number, monthIndex: number): Date[] {
  const firstDayOfMonth = new Date(year, monthIndex, 1);
  // Monday-first offset (Mon=0 ... Sun=6)
  const jsDay = firstDayOfMonth.getDay();
  const mondayOffset = jsDay === 0 ? 6 : jsDay - 1;
  const gridStart = new Date(year, monthIndex, 1 - mondayOffset);

  const days: Date[] = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    days.push(d);
  }
  return days;
}

export function CalendarAvailability({
  slots,
  loading,
  holidays,
  operationalHolidayOverrides,
  holidayCalendarSource,
  whatsappNumber,
  selectedDate,
  onSelectDate,
  onBookSlot,
}: CalendarAvailabilityProps) {
  const todayKey = useMemo(() => toDateKey(new Date()), []);
  const initialDate = selectedDate ? new Date(`${selectedDate}T00:00:00`) : new Date();
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());
  const [roomFilter, setRoomFilter] = useState<RoomFilter>('Semua');
  const [activeSlotDetail, setActiveSlotDetail] = useState<PublicBookingSlot | null>(null);

  useEffect(() => {
    if (!selectedDate) return;
    const [y, m] = selectedDate.split('-').map(Number);
    if (y && m) {
      setViewYear(y);
      setViewMonth(m - 1);
    }
  }, [selectedDate]);

  const filteredSlots = useMemo(() => {
    return slots.filter((slot) => {
      if (roomFilter !== 'Semua') {
        if (slot.room !== 'All Area' && slot.room !== roomFilter) {
          return false;
        }
      }
      return true;
    });
  }, [slots, roomFilter]);

  const monthDays = useMemo(
    () => getMonthGridDays(viewYear, viewMonth),
    [viewYear, viewMonth],
  );

  // Horizontal 10-day strip for mobile thumb navigation around selectedDate
  const mobileStripDays = useMemo(() => {
    const anchor = new Date(`${selectedDate || todayKey}T00:00:00`);
    const start = new Date(anchor);
    start.setDate(anchor.getDate() - 2);
    const list: Date[] = [];
    for (let i = 0; i < 10; i += 1) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      list.push(d);
    }
    return list;
  }, [selectedDate, todayKey]);

  const slotsByDate = useMemo(() => {
    const map = new Map<string, PublicBookingSlot[]>();
    for (const day of monthDays) {
      const key = toDateKey(day);
      const daySlots = filteredSlots
        .filter((s) => s.startDate <= key && key <= s.endDate)
        .sort((a, b) => a.startTime.localeCompare(b.startTime));
      map.set(key, daySlots);
    }
    return map;
  }, [monthDays, filteredSlots]);

  const selectedDayInfo = useMemo(
    () =>
      getDayOperationalInfo(
        selectedDate,
        holidays,
        operationalHolidayOverrides,
      ),
    [selectedDate, holidays, operationalHolidayOverrides],
  );

  const selectedDaySlots = useMemo(() => {
    return filteredSlots
      .filter((s) => s.startDate <= selectedDate && selectedDate <= s.endDate)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [filteredSlots, selectedDate]);

  const currentMonthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;
  const currentMonthEventCount = useMemo(
    () =>
      filteredSlots.filter(
        (s) =>
          s.startDate.startsWith(currentMonthPrefix) ||
          s.endDate.startsWith(currentMonthPrefix),
      ).length,
    [filteredSlots, currentMonthPrefix],
  );

  const fallbackAgendaDate = useMemo(() => {
    if (currentMonthEventCount > 0 || filteredSlots.length === 0) return null;
    const sorted = [...filteredSlots].sort((a, b) =>
      a.startDate.localeCompare(b.startDate),
    );
    const upcoming = sorted.find((s) => s.startDate >= todayKey);
    return (upcoming || sorted[sorted.length - 1]).startDate;
  }, [currentMonthEventCount, filteredSlots, todayKey]);

  function handlePrevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleJumpToday() {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    onSelectDate(toDateKey(now));
  }

  const roomsToInspect: ('Komunal Area' | 'Meeting Room')[] =
    roomFilter === 'Semua'
      ? ['Komunal Area', 'Meeting Room']
      : [roomFilter];

  return (
    <section id="jadwal" className="mx-auto max-w-7xl px-4 pt-8 pb-10 sm:px-6 lg:pt-12">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Kalender Ketersediaan Ruangan
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Pilih tanggal untuk melihat ruangan yang sudah terbooking serta slot jam yang masih tersedia (09:00–18:00 WIB).
          </p>
          <p
            role={holidayCalendarSource === 'fallback' ? 'status' : undefined}
            className={`mt-1 text-xs ${
              holidayCalendarSource === 'fallback'
                ? 'text-amber-700'
                : 'text-slate-500'
            }`}
          >
            {holidayCalendarSource === 'loading'
              ? 'Memuat tanggal merah nasional...'
              : holidayCalendarSource === 'google'
                ? 'Tanggal merah nasional dan cuti bersama mengikuti Kalender Google Indonesia.'
                : 'Kalender Google belum tersedia; sementara memakai daftar tanggal merah bawaan (2026–2027).'}
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div
            role="tablist"
            aria-label="Filter ruangan"
            className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1"
          >
            {(['Semua', 'Komunal Area', 'Meeting Room'] as RoomFilter[]).map(
              (tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={roomFilter === tab}
                  onClick={() => setRoomFilter(tab)}
                  className={`min-h-[36px] rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    roomFilter === tab
                      ? 'bg-white text-[#006DB0] shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab === 'Semua' ? 'Semua' : tab === 'Komunal Area' ? 'Komunal' : 'Meeting'}
                </button>
              ),
            )}
          </div>
        </div>
      </div>

      {/* Mobile Quick Date Scroller */}
      <div className="mt-5 md:hidden">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-600">
            Pilih Tanggal Cepat
          </span>
          <button
            type="button"
            onClick={handleJumpToday}
            className="text-xs font-semibold text-[#006DB0]"
          >
            Hari Ini
          </button>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-2">
          {mobileStripDays.map((d) => {
            const key = toDateKey(d);
            const isSelected = key === selectedDate;
            const op = getDayOperationalInfo(
              key,
              holidays,
              operationalHolidayOverrides,
            );
            const count = slots.filter(
              (s) => s.startDate <= key && key <= s.endDate,
            ).length;
            const dayAbbr = WEEKDAY_LABELS[d.getDay() === 0 ? 6 : d.getDay() - 1];
            return (
              <button
                key={key}
                type="button"
                aria-label={`${formatIndonesianDate(key)}${op.holidayName ? `, ${op.holidayName}` : ''}`}
                title={op.holidayName || undefined}
                onClick={() => {
                  onSelectDate(key);
                  setViewYear(d.getFullYear());
                  setViewMonth(d.getMonth());
                }}
                className={`flex min-h-[60px] min-w-[54px] shrink-0 flex-col items-center justify-center rounded-xl border px-2.5 py-2 transition-colors ${
                  isSelected
                    ? 'border-[#006DB0] bg-[#006DB0] text-white'
                    : op.isOperational
                      ? 'border-slate-200 bg-white text-slate-800'
                      : 'border-slate-200 bg-slate-100 text-slate-400'
                }`}
              >
                <span className="text-[11px] font-medium">{dayAbbr}</span>
                <span className="font-mono text-base font-bold tabular-nums">
                  {d.getDate()}
                </span>
                <span
                  className={`text-[10px] font-medium tabular-nums ${
                    isSelected ? 'text-[#ECBC1E]' : 'text-[#006DB0]'
                  }`}
                >
                  {count > 0 ? `${count} ac` : op.isOperational ? 'Kosong' : 'Libur'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-12 items-start">
        {/* Left: Month Calendar Grid */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 sm:px-5">
            <div className="flex items-center gap-2.5">
              <CalendarIcon className="h-5 w-5 text-[#006DB0]" />
              <h3 className="font-display text-lg sm:text-xl font-bold text-slate-900">
                {INDONESIAN_MONTHS[viewMonth]} {viewYear}
              </h3>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleJumpToday}
                className="min-h-[38px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="Bulan sebelumnya"
                className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleNextMonth}
                aria-label="Bulan berikutnya"
                className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-600">
            {WEEKDAY_LABELS.map((label, idx) => (
              <div
                key={label}
                className={`py-2.5 ${idx >= 5 ? 'text-rose-600' : ''}`}
              >
                {label}
              </div>
            ))}
          </div>

          {loading ? (
            <div className="grid grid-cols-7 gap-px bg-slate-200">
              {Array.from({ length: 35 }).map((_, i) => (
                <div key={i} className="h-20 sm:h-24 bg-white p-2 animate-pulse">
                  <div className="h-4 w-5 rounded bg-slate-200" />
                  <div className="mt-2 h-3 w-full rounded bg-slate-100" />
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-7 gap-px bg-slate-200">
              {monthDays.map((dayObj) => {
                const key = toDateKey(dayObj);
                const isCurrentMonth = dayObj.getMonth() === viewMonth;
                const isSelected = key === selectedDate;
                const isToday = key === todayKey;
                const opInfo = getDayOperationalInfo(
                  key,
                  holidays,
                  operationalHolidayOverrides,
                );
                const daySlots = slotsByDate.get(key) || [];

                return (
                  <button
                    key={key}
                    type="button"
                    aria-label={`${formatIndonesianDate(key)}${opInfo.holidayName ? `, ${opInfo.holidayName}` : ''}`}
                    title={opInfo.holidayName || undefined}
                    onClick={() => {
                      onSelectDate(key);
                      setActiveSlotDetail(null);
                    }}
                    className={`group relative flex min-h-[76px] sm:min-h-[96px] flex-col items-stretch p-1.5 sm:p-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#00ADE5] ${
                      isSelected
                        ? 'bg-sky-50 ring-2 ring-inset ring-[#006DB0]'
                        : !opInfo.isOperational
                          ? 'bg-slate-50/90 hover:bg-slate-100'
                          : 'bg-white hover:bg-sky-50/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-md font-mono text-xs font-semibold tabular-nums ${
                          isToday
                            ? 'bg-[#006DB0] text-white'
                            : !isCurrentMonth
                              ? 'text-slate-300'
                              : !opInfo.isOperational
                                ? 'text-rose-500'
                                : 'text-slate-800'
                        }`}
                      >
                        {dayObj.getDate()}
                      </span>
                      {opInfo.holidayName && isCurrentMonth && (
                        <span className="hidden sm:inline text-[10px] font-medium text-rose-600 truncate max-w-[65%]" title={opInfo.holidayName}>
                          {opInfo.holidayName}
                        </span>
                      )}
                    </div>

                    <div className="mt-1 space-y-1 overflow-hidden">
                      {daySlots.slice(0, 2).map((ev) => {
                        const isPubliclyVisible =
                          ev.status === 'Approved' ||
                          ev.status === 'Upcoming' ||
                          ev.status === 'Done';
                        return (
                          <div
                            key={ev.id}
                            title={
                              isPubliclyVisible
                                ? `${ev.eventName} · ${ev.organizationName} (${ev.startTime}–${ev.endTime} WIB)`
                                : `*** · ${ev.room} (${ev.startTime}–${ev.endTime} WIB)`
                            }
                            className={`truncate rounded px-1.5 py-0.5 text-[10px] font-medium leading-tight ${
                              ev.room === 'All Area'
                                ? 'bg-[#006DB0] text-white'
                                : ev.room === 'Komunal Area'
                                  ? 'bg-sky-100 text-[#00588F]'
                                  : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            <span className="hidden sm:inline font-mono tabular-nums">
                              {ev.startTime}{' '}
                            </span>
                            {isPubliclyVisible ? ev.eventName : `*** · ${ev.room}`}
                          </div>
                        );
                      })}
                      {daySlots.length > 2 && (
                        <div className="text-[10px] font-semibold text-[#006DB0] px-1">
                          +{daySlots.length - 2} lagi
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-200 border border-[#006DB0]/30" />
                Komunal Area
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-200 border border-amber-500/30" />
                Meeting Room
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#006DB0]" />
                All Area
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-slate-200" />
                Hari Libur / Akhir Pekan
              </span>
            </div>

            {fallbackAgendaDate && (
              <button
                type="button"
                onClick={() => onSelectDate(fallbackAgendaDate)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-[#006DB0] hover:bg-sky-100"
              >
                <CalendarIcon className="h-3.5 w-3.5" />
                <span>Lihat agenda terjadwal ({formatShortDate(fallbackAgendaDate)})</span>
              </button>
            )}
          </div>
        </div>

        {/* Right: Selected Day Availability & Hourly Slots */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <p className="text-xs font-semibold text-[#006DB0]">
                Detail Jadwal Harian
              </p>
              <h3 className="font-display text-xl font-bold text-slate-900 mt-0.5">
                {formatIndonesianDate(selectedDate)}
              </h3>
            </div>

            {selectedDayInfo.isOperational ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                <span>Operasional 09:00–18:00 WIB</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600">
                <Lock className="h-4 w-4" />
                <span>Libur Operasional</span>
              </span>
            )}
          </div>

          {!selectedDayInfo.isOperational && (
            <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50/70 p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 mt-0.5" />
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    {selectedDaySlots.length > 0
                      ? 'Hari Libur Operasional · Terdapat Event dengan Izin Khusus'
                      : 'Hub Tutup pada Tanggal Ini'}
                  </h4>
                  <p className="mt-1 text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {selectedDayInfo.reason} Peminjaman mandiri melalui form hanya
                    dibuka untuk hari operasional Senin–Jumat pukul 09:00–18:00 WIB.
                  </p>
                  <a
                    href={buildOutOfHoursWhatsAppUrl(whatsappNumber, selectedDate)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3.5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#16A34A] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-[#15803D]"
                  >
                    <MessageCircle className="h-4 w-4" />
                    <span>Mau berkegiatan di luar jam operasional? Hubungi pengelola</span>
                  </a>
                </div>
              </div>
            </div>
          )}

          {(selectedDayInfo.isOperational || selectedDaySlots.length > 0) && (
            <div className="mt-5 space-y-6">
              {/* Booked Events List on Selected Day */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 mb-2.5">
                  Agenda Terjadwal ({selectedDaySlots.length})
                </h4>
                {selectedDaySlots.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center">
                    <p className="text-sm font-medium text-slate-700">
                      Seluruh ruangan masih tersedia pada tanggal ini.
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Klik salah satu slot jam di bawah untuk langsung mengisi form booking.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {selectedDaySlots.map((ev) => {
                    const isPubliclyVisible =
                      ev.status === 'Approved' ||
                      ev.status === 'Upcoming' ||
                      ev.status === 'Done';
                      return (
                        <button
                          key={ev.id}
                          type="button"
                          onClick={() =>
                            setActiveSlotDetail(
                              activeSlotDetail?.id === ev.id ? null : ev,
                            )
                          }
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 text-left transition-colors hover:border-[#006DB0]/50 hover:bg-sky-50/40"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-slate-900 truncate">
                                {isPubliclyVisible ? ev.eventName : '***'}
                              </p>
                              <p className="mt-0.5 text-xs text-slate-600">
                                <span className="font-medium text-slate-700">
                                  {isPubliclyVisible ? ev.organizationName : '***'}
                                </span>{' '}
                                · {ev.room}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                                {ev.startDate === ev.endDate
                                  ? formatShortDate(ev.startDate)
                                  : `${formatShortDate(ev.startDate)} – ${formatShortDate(ev.endDate)}`}
                              </p>
                            </div>
                            <span className="shrink-0 font-mono text-xs font-semibold text-[#006DB0] tabular-nums">
                              {ev.startTime}–{ev.endTime} WIB
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                            {isPubliclyVisible ? (
                              <>
                                <span>{ev.eventType}</span>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 tabular-nums">
                                  <Users className="h-3 w-3" />
                                  {ev.participantCount} pax
                                </span>
                                <span aria-hidden="true">·</span>
                              </>
                            ) : (
                              <>
                                <span>Ruangan: {ev.room}</span>
                                <span aria-hidden="true">·</span>
                              </>
                            )}
                            <span
                              className={`font-semibold ${
                                ev.status === 'Approved' || ev.status === 'Done'
                                  ? 'text-emerald-700'
                                  : ev.status === 'Upcoming'
                                    ? 'text-[#006DB0]'
                                    : ev.status === 'Rejected' || ev.status === 'Canceled'
                                      ? 'text-rose-600'
                                      : 'text-amber-700'
                              }`}
                            >
                              {ev.status}
                            </span>
                          </div>

                          {activeSlotDetail?.id === ev.id && (
                            <div className="mt-3 border-t border-slate-200 pt-2.5 text-xs text-slate-600 space-y-1">
                              <div>
                                <strong className="text-slate-800">Date Start – Date End:</strong>{' '}
                                {formatShortDate(ev.startDate)}
                                {ev.endDate !== ev.startDate
                                  ? ` – ${formatShortDate(ev.endDate)}`
                                  : ''}
                              </div>
                              <div>
                                <strong className="text-slate-800">Time Start – Time End:</strong>{' '}
                                {ev.startTime}–{ev.endTime} WIB
                              </div>
                              <div>
                                <strong className="text-slate-800">Ruangan:</strong>{' '}
                                {ev.room}
                              </div>
                              <div>
                                <strong className="text-slate-800">Organizer:</strong>{' '}
                                {isPubliclyVisible ? ev.organizationName : '***'}
                              </div>
                              {isPubliclyVisible && (
                                <>
                                  <div>
                                    <strong className="text-slate-800">PIC GSIH:</strong>{' '}
                                    {ev.picGsih} ·{' '}
                                    <strong className="text-slate-800">Peserta:</strong>{' '}
                                    {ev.participantType}
                                  </div>
                                  {ev.layout && (
                                    <div>
                                      <strong className="text-slate-800">Layout:</strong>{' '}
                                      {ev.layout}
                                    </div>
                                  )}
                                </>
                              )}
                              <p className="text-[11px] text-rose-700 font-medium pt-0.5">
                                Slot ruangan &amp; jam ini sudah terbooking dan tidak dapat dipilih.
                              </p>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Hourly Room Slot Availability Matrix */}
              {selectedDayInfo.isOperational && (
              <div className="space-y-4">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Ketersediaan Jam per Ruangan (Klik slot tersedia untuk booking)
                </h4>

                {roomsToInspect.map((roomName) => (
                  <div
                    key={roomName}
                    className="rounded-xl border border-slate-200 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <h5 className="font-display text-base font-bold text-slate-900">
                        {roomName}
                      </h5>
                      <span className="text-xs text-slate-500">
                        {roomName === 'Komunal Area' ? '20–75 pax' : '5–10 pax'}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {HOURLY_TIMELINE_SLOTS.map((slot) => {
                        const conflicts = findConflictingBookings(slots, {
                          room: roomName,
                          startDate: selectedDate,
                          endDate: selectedDate,
                          startTime: slot.start,
                          endTime: slot.end,
                        });
                        const isOccupied = conflicts.length > 0;

                        return (
                          <button
                            key={`${roomName}-${slot.start}`}
                            type="button"
                            disabled={isOccupied}
                            onClick={() =>
                              onBookSlot({
                                date: selectedDate,
                                room: roomName,
                                startTime: slot.start,
                                endTime: slot.end,
                              })
                            }
                            title={
                              isOccupied
                                ? conflicts[0].status === 'Approved'
                                  ? `Terbooking: ${conflicts[0].eventName} (${conflicts[0].organizationName})`
                                  : `Terbooking: *** (${conflicts[0].room} · ${slot.start}–${slot.end} WIB)`
                                : `Booking ${roomName} pukul ${slot.start}–${slot.end} WIB`
                            }
                            className={`flex min-h-[44px] flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-center transition-colors ${
                              isOccupied
                                ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                                : 'border-emerald-200 bg-emerald-50/70 text-emerald-900 hover:border-[#006DB0] hover:bg-sky-50 hover:text-[#006DB0]'
                            }`}
                          >
                            <span className="font-mono text-xs font-semibold tabular-nums">
                              {slot.start}–{slot.end}
                            </span>
                            <span className="text-[10px] font-medium truncate max-w-full">
                              {isOccupied ? 'Terbooking' : 'Tersedia'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}

                <button
                  type="button"
                  onClick={() =>
                    onBookSlot({
                      date: selectedDate,
                      room: roomFilter === 'Semua' ? 'Komunal Area' : roomFilter,
                      startTime: '09:00',
                      endTime: '12:00',
                    })
                  }
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#006DB0] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#00588F]"
                >
                  <Plus className="h-4 w-4" />
                  <span>Isi Form Booking untuk Tanggal Ini</span>
                </button>
              </div>
              )}
            </div>
          )}

          <div className="mt-5 border-t border-slate-200 pt-4 text-xs">
            <div className="flex flex-wrap items-center gap-1.5 text-slate-600">
              <MessageCircle className="h-3.5 w-3.5 shrink-0 text-[#006DB0]" />
              <span>Hmm, kegiatan Anda rencananya di luar jam operasional?</span>
              <a
                href={buildOutOfHoursWhatsAppUrl(whatsappNumber, selectedDate)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#006DB0] underline hover:text-[#00588F]"
              >
                Hubungi pengelola
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
