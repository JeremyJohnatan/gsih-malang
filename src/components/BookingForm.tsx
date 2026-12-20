import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Info,
  Send,
  X,
} from 'lucide-react';
import type {
  BookingInput,
  BookingRecord,
  EventType,
  LayoutType,
  ParticipantType,
  PicName,
  PublicBookingSlot,
  RoomType,
} from '../types/booking.ts';
import type { HolidayCalendar } from '../utils/calendar.ts';
import {
  buildOutOfHoursWhatsAppUrl,
  findConflictingBookings,
  getDateRangeKeys,
  getDayOperationalInfo,
  getMaxBookingCapacity,
  LAYOUT_MAX_PAX,
  MEETING_ROOM_MAX_PAX,
  OPERATIONAL_TIME_OPTIONS,
  timeToMinutes,
} from '../utils/calendar.ts';
import { LayoutSchematicIcon } from './BrandLogos.tsx';
import { SignaturePad } from './SignaturePad.tsx';

interface BookingFormProps {
  slots: PublicBookingSlot[];
  holidays: HolidayCalendar;
  operationalHolidayOverrides: readonly string[];
  whatsappNumber: string;
  googleFormUrl: string;
  preset: {
    date: string;
    room: RoomType;
    startTime: string;
    endTime: string;
  } | null;
  onSuccess: (booking: BookingRecord) => void;
}

const EVENT_TYPES: EventType[] = [
  'Meetup',
  'Workshop',
  'Talkshow',
  'FGD',
  'Conference',
  'Hackathon',
  'Bootcamp',
  'Competition',
  'Demo Day',
  'Awarding',
];

const PIC_OPTIONS: PicName[] = ['Frontdesk', 'Fikri', 'Irfan', 'Arga'];

const ROOM_OPTIONS: RoomType[] = ['Komunal Area', 'Meeting Room', 'All Area'];

const LAYOUT_OPTIONS: LayoutType[] = [
  'Classroom (meja & kursi)',
  'U shape (meja & kursi)',
  'Hanya kursi',
];

const PARTICIPANT_TYPES: ParticipantType[] = [
  'Open for Public',
  'Internal Only',
  'Invitation Only',
];

export function BookingForm({
  slots,
  holidays,
  operationalHolidayOverrides,
  whatsappNumber,
  googleFormUrl,
  preset,
  onSuccess,
}: BookingFormProps) {
  const [organizationName, setOrganizationName] = useState('');
  const [eventName, setEventName] = useState('');
  const [eventType, setEventType] = useState<EventType>('Workshop');
  const [eventDescription, setEventDescription] = useState('');
  const [startDate, setStartDate] = useState(preset?.date || '');
  const [endDate, setEndDate] = useState(preset?.date || '');
  const [startTime, setStartTime] = useState(preset?.startTime || '09:00');
  const [endTime, setEndTime] = useState(preset?.endTime || '12:00');
  const [participantCount, setParticipantCount] = useState('25');
  const [picGsih, setPicGsih] = useState<PicName>('Frontdesk');
  const [room, setRoom] = useState<RoomType>(preset?.room || 'Komunal Area');
  const [layout, setLayout] = useState<LayoutType>('Classroom (meja & kursi)');
  const [participantType, setParticipantType] =
    useState<ParticipantType>('Open for Public');
  const [renterName, setRenterName] = useState('');
  const [renterPhone, setRenterPhone] = useState('');
  const [renterEmail, setRenterEmail] = useState('');
  const [documentUrl, setDocumentUrl] = useState('');
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [signatureDataUrl, setSignatureDataUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [capacitySyncNotice, setCapacitySyncNotice] = useState('');
  const [sopModalOpen, setSopModalOpen] = useState(false);
  const [sopContent, setSopContent] = useState('');
  const [loadingSop, setLoadingSop] = useState(false);

  async function handleOpenSopModal() {
    setSopModalOpen(true);
    if (sopContent) return;
    setLoadingSop(true);
    try {
      const res = await fetch('/assets/aistudio/GSIHMLG_-_SOP_Facility_da09908c');
      if (res.ok) {
        const text = await res.text();
        setSopContent(text.replace(/^\uFEFF/, ''));
      } else {
        setSopContent('Gagal memuat dokumen SOP. Silakan coba lagi beberapa saat.');
      }
    } catch {
      setSopContent('Gagal memuat dokumen SOP. Silakan coba lagi beberapa saat.');
    } finally {
      setLoadingSop(false);
    }
  }

  useEffect(() => {
    if (!preset) return;
    if (preset.date) {
      setStartDate(preset.date);
      setEndDate(preset.date);
    }
    if (preset.room) {
      setRoom(preset.room);
      const presetMax = getMaxBookingCapacity(
        preset.room,
        preset.room === 'Meeting Room' ? undefined : layout,
      );
      setParticipantCount((prev) => {
        const num = Number(prev) || 1;
        if (preset.room === 'Meeting Room' && num > MEETING_ROOM_MAX_PAX) {
          return String(MEETING_ROOM_MAX_PAX);
        }
        if (num > presetMax) {
          return String(presetMax);
        }
        if (preset.room !== 'Meeting Room' && num < 10) {
          return String(Math.min(25, presetMax));
        }
        return prev;
      });
      setCapacitySyncNotice('');
    }
    if (preset.startTime) setStartTime(preset.startTime);
    if (preset.endTime) setEndTime(preset.endTime);
  }, [preset, layout]);

  const operationalIssues = useMemo(() => {
    if (!startDate || !endDate) return [];
    if (startDate > endDate) {
      return ['Tanggal mulai tidak boleh melewati tanggal akhir event.'];
    }
    const keys = getDateRangeKeys(startDate, endDate);
    const issues: string[] = [];
    for (const k of keys) {
      const info = getDayOperationalInfo(
        k,
        holidays,
        operationalHolidayOverrides,
      );
      if (!info.isOperational && info.reason) {
        issues.push(`${k}: ${info.reason}`);
      }
    }
    return issues;
  }, [startDate, endDate, holidays, operationalHolidayOverrides]);

  const timeRangeValid = useMemo(() => {
    return timeToMinutes(startTime) < timeToMinutes(endTime);
  }, [startTime, endTime]);

  const maxCapacity = useMemo(
    () =>
      getMaxBookingCapacity(room, room === 'Meeting Room' ? undefined : layout),
    [room, layout],
  );

  const parsedParticipantCount = Number(participantCount);

  const capacityIssue = useMemo(() => {
    if (
      !participantCount.trim() ||
      !Number.isFinite(parsedParticipantCount) ||
      parsedParticipantCount < 1
    ) {
      return 'Jumlah peserta minimal 1 pax.';
    }
    if (parsedParticipantCount > maxCapacity) {
      if (room === 'Meeting Room') {
        return `Jumlah peserta (${parsedParticipantCount} pax) melebihi kapasitas maksimal Meeting Room (${MEETING_ROOM_MAX_PAX} pax).`;
      }
      if (room === 'All Area') {
        return `Jumlah peserta (${parsedParticipantCount} pax) melebihi kapasitas maksimal All Area dengan layout ${layout} (${maxCapacity} pax).`;
      }
      return `Jumlah peserta (${parsedParticipantCount} pax) melebihi kapasitas maksimal Komunal Area layout ${layout} (${maxCapacity} pax).`;
    }
    return '';
  }, [participantCount, parsedParticipantCount, maxCapacity, room, layout]);

  function handleRoomSelect(nextRoom: RoomType) {
    setRoom(nextRoom);
    const nextMax = getMaxBookingCapacity(
      nextRoom,
      nextRoom === 'Meeting Room' ? undefined : layout,
    );
    const current = Number(participantCount);
    if (Number.isFinite(current) && current > nextMax) {
      setParticipantCount(String(nextMax));
      setCapacitySyncNotice(
        `Jumlah peserta otomatis disesuaikan ke ${nextMax} pax sesuai kapasitas maksimal ${nextRoom}.`,
      );
    } else {
      setCapacitySyncNotice('');
    }
  }

  function handleLayoutSelect(nextLayout: LayoutType) {
    setLayout(nextLayout);
    const nextMax = getMaxBookingCapacity(room, nextLayout);
    const current = Number(participantCount);
    if (Number.isFinite(current) && current > nextMax) {
      setParticipantCount(String(nextMax));
      setCapacitySyncNotice(
        `Jumlah peserta otomatis disesuaikan ke ${nextMax} pax sesuai kapasitas maksimal layout ${nextLayout}.`,
      );
    } else {
      setCapacitySyncNotice('');
    }
  }

  const conflicts = useMemo(() => {
    if (!startDate || !endDate || !timeRangeValid) return [];
    return findConflictingBookings(slots, {
      room,
      startDate,
      endDate,
      startTime,
      endTime,
    });
  }, [slots, room, startDate, endDate, startTime, endTime, timeRangeValid]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage('');

    if (operationalIssues.length > 0) {
      setErrorMessage(
        'Tanggal yang dipilih mencakup hari libur/akhir pekan. Hubungi pengelola untuk pengajuan khusus di luar jam operasional.',
      );
      return;
    }
    if (!timeRangeValid) {
      setErrorMessage('Jam selesai harus lebih besar dari jam mulai pelaksanaan.');
      return;
    }
    if (capacityIssue) {
      setErrorMessage(capacityIssue);
      return;
    }
    if (conflicts.length > 0) {
      setErrorMessage(
        `Slot sudah terbooking oleh "${conflicts[0].eventName}". Silakan pilih ruangan, tanggal, atau jam lain.`,
      );
      return;
    }
    if (!agreedTerms) {
      setErrorMessage(
        'Centang persetujuan Syarat & Ketentuan penggunaan ruangan sebelum mengirim form.',
      );
      return;
    }
    if (!signatureDataUrl) {
      setErrorMessage(
        'Silakan bubuhkan tanda tangan digital Anda langsung di area tanda tangan.',
      );
      return;
    }

    const rawDocUrl = documentUrl.trim();
    const normalizedDocUrl =
      rawDocUrl && !/^https?:\/\//i.test(rawDocUrl)
        ? `https://${rawDocUrl}`
        : rawDocUrl;

    try {
      const parsedDoc = new URL(normalizedDocUrl);
      if (parsedDoc.protocol !== 'http:' && parsedDoc.protocol !== 'https:') {
        throw new Error('invalid');
      }
    } catch {
      setErrorMessage(
        'Link dokumen proposal/TOR kegiatan harus berupa URL valid (misalnya https://drive.google.com/...).',
      );
      return;
    }

    const payload: BookingInput = {
      organizationName: organizationName.trim(),
      eventName: eventName.trim(),
      eventType,
      eventDescription: eventDescription.trim(),
      startDate,
      endDate,
      startTime,
      endTime,
      participantCount: Number(participantCount) || 1,
      picGsih,
      room,
      layout: room === 'Meeting Room' ? undefined : layout,
      participantType,
      renterName: renterName.trim(),
      renterPhone: renterPhone.trim(),
      renterEmail: renterEmail.trim(),
      documentUrl: normalizedDocUrl,
      agreedTerms,
      signatureDataUrl,
    };

    setSubmitting(true);
    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        booking?: BookingRecord;
        error?: string;
      };
      if (!res.ok || !data.booking) {
        setErrorMessage(data.error || 'Gagal menyimpan pengajuan booking.');
        return;
      }

      onSuccess(data.booking);
      setEventName('');
      setEventDescription('');
      setDocumentUrl('');
      setAgreedTerms(false);
      setSignatureDataUrl('');
    } catch {
      setErrorMessage('Terjadi gangguan koneksi ke server. Silakan coba lagi.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section id="booking" className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:py-14">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Form Booking Space GSIH Malang
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Lengkapi seluruh kebutuhan kegiatan Anda pada form di bawah ini
          </p>
        </div>

        {googleFormUrl && (
          <a
            href={googleFormUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-2 self-start rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:border-[#006DB0] hover:text-[#006DB0] whitespace-nowrap shrink-0"
          >
            <ExternalLink className="h-4 w-4" />
            <span>Link Alternatif Google Form</span>
          </a>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="mt-6 space-y-6"
      >
        {/* 14 Booking Fields (Sections 01 - 03) */}
        <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
          <div>
            <h3 className="font-display text-lg font-bold text-slate-900">
              01. Informasi Acara &amp; Organisasi
            </h3>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label
                  htmlFor="organizationName"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  1. Nama Organisasi / Komunitas *
                </label>
                <input
                  id="organizationName"
                  type="text"
                  required
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder="Contoh: Malang Tech Community / PT Inovasi Nusantara"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="eventName"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  2. Nama Event *
                </label>
                <input
                  id="eventName"
                  type="text"
                  required
                  value={eventName}
                  onChange={(e) => setEventName(e.target.value)}
                  placeholder="Contoh: Workshop Product Discovery untuk Founder Startup"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                />
              </div>

              <div>
                <label
                  htmlFor="eventType"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  3. Tipe Event *
                </label>
                <select
                  id="eventType"
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value as EventType)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                >
                  {EVENT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="participantType"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  4. Jenis Peserta *
                </label>
                <select
                  id="participantType"
                  value={participantType}
                  onChange={(e) =>
                    setParticipantType(e.target.value as ParticipantType)
                  }
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                >
                  {PARTICIPANT_TYPES.map((pt) => (
                    <option key={pt} value={pt}>
                      {pt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="eventDescription"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  5. Deskripsi Event *
                </label>
                <textarea
                  id="eventDescription"
                  required
                  rows={3}
                  value={eventDescription}
                  onChange={(e) => setEventDescription(e.target.value)}
                  placeholder="Jelaskan singkat agenda acara, tujuan kegiatan, serta kebutuhan khusus peralatan/audio visual..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                />
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-6">
            <h3 className="font-display text-lg font-bold text-slate-900">
              02. Jadwal, Ruangan &amp; Layout
            </h3>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <span className="block text-xs font-semibold text-slate-700 mb-2">
                  6. Tanggal Pelaksanaan Event *
                </span>
                <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <div>
                    <label
                      htmlFor="startDate"
                      className="block text-xs font-medium text-slate-600 mb-1.5"
                    >
                      a. Tanggal Mulai Event *
                    </label>
                    <input
                      id="startDate"
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        if (!endDate || e.target.value > endDate) {
                          setEndDate(e.target.value);
                        }
                      }}
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 tabular-nums focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="endDate"
                      className="block text-xs font-medium text-slate-600 mb-1.5"
                    >
                      b. Tanggal Akhir Event *
                    </label>
                    <input
                      id="endDate"
                      type="date"
                      required
                      min={startDate}
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 tabular-nums focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                    />
                  </div>
                </div>
              </div>

              <div className="sm:col-span-2">
                <span className="block text-xs font-semibold text-slate-700 mb-2">
                  7. Waktu Pelaksanaan Event (WIB) *
                </span>
                <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <div>
                    <label
                      htmlFor="startTime"
                      className="block text-xs font-medium text-slate-600 mb-1.5"
                    >
                      a. Jam Mulai *
                    </label>
                    <select
                      id="startTime"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 tabular-nums focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                    >
                      {OPERATIONAL_TIME_OPTIONS.slice(0, -1).map((t) => (
                        <option key={t} value={t}>
                          {t} WIB
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="endTime"
                      className="block text-xs font-medium text-slate-600 mb-1.5"
                    >
                      b. Jam Selesai *
                    </label>
                    <select
                      id="endTime"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 font-mono text-sm text-slate-900 tabular-nums focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                    >
                      {OPERATIONAL_TIME_OPTIONS.slice(1).map((t) => (
                        <option key={t} value={t}>
                          {t} WIB
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="participantCount"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  8. Jumlah Peserta (Pax) *
                </label>
                <input
                  id="participantCount"
                  type="number"
                  min={1}
                  max={maxCapacity}
                  required
                  value={participantCount}
                  onChange={(e) => {
                    setCapacitySyncNotice('');
                    setParticipantCount(e.target.value);
                  }}
                  className={`min-h-[44px] w-full rounded-xl border bg-white px-3.5 text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 ${
                    capacityIssue
                      ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                      : 'border-slate-300 focus:border-[#006DB0] focus:ring-[#00ADE5]/25'
                  }`}
                />
                <p className="mt-1.5 text-[11px] font-medium text-slate-500 tabular-nums">
                  Batas kapasitas {room}
                  {room !== 'Meeting Room' ? ` (${layout})` : ''}: maksimal{' '}
                  <strong className="text-slate-700">{maxCapacity} pax</strong>.
                </p>
                {capacitySyncNotice && !capacityIssue && (
                  <p className="mt-1 text-[11px] font-medium text-[#006DB0]">
                    {capacitySyncNotice}
                  </p>
                )}
                {capacityIssue && (
                  <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-[11px] text-rose-900 space-y-2">
                    <div className="flex items-start gap-1.5 font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600 mt-0.5" />
                      <span>{capacityIssue}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCapacitySyncNotice('');
                          setParticipantCount(String(maxCapacity));
                        }}
                        className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        Sesuaikan ke {maxCapacity} pax
                      </button>
                      {room !== 'Meeting Room' &&
                        layout !== 'Hanya kursi' &&
                        parsedParticipantCount <=
                          getMaxBookingCapacity(room, 'Hanya kursi') && (
                          <button
                            type="button"
                            onClick={() => handleLayoutSelect('Hanya kursi')}
                            className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 font-semibold text-[#006DB0] hover:bg-sky-50"
                          >
                            Ubah ke layout Hanya kursi (maks.{' '}
                            {getMaxBookingCapacity(room, 'Hanya kursi')} pax)
                          </button>
                        )}
                      {room === 'Meeting Room' &&
                        parsedParticipantCount <= LAYOUT_MAX_PAX['Hanya kursi'] && (
                          <button
                            type="button"
                            onClick={() => {
                              const targetLayout: LayoutType =
                                parsedParticipantCount <=
                                LAYOUT_MAX_PAX['U shape (meja & kursi)']
                                  ? 'U shape (meja & kursi)'
                                  : parsedParticipantCount <=
                                      LAYOUT_MAX_PAX['Classroom (meja & kursi)']
                                    ? 'Classroom (meja & kursi)'
                                    : 'Hanya kursi';
                              setRoom('Komunal Area');
                              setLayout(targetLayout);
                              setCapacitySyncNotice('');
                            }}
                            className="rounded-lg border border-sky-300 bg-white px-2.5 py-1 font-semibold text-[#006DB0] hover:bg-sky-50"
                          >
                            Pindah ke Komunal Area
                          </button>
                        )}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label
                  htmlFor="picGsih"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  9. PIC GSIH *
                </label>
                <select
                  id="picGsih"
                  value={picGsih}
                  onChange={(e) => setPicGsih(e.target.value as PicName)}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                >
                  {PIC_OPTIONS.map((pic) => (
                    <option key={pic} value={pic}>
                      {pic}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <span className="block text-xs font-semibold text-slate-700 mb-2">
                  10. Penggunaan Ruangan *
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {ROOM_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleRoomSelect(opt)}
                      className={`min-h-[48px] rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                        room === opt
                          ? 'border-[#006DB0] bg-sky-50 text-[#006DB0]'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-sm font-bold">{opt}</div>
                      <div className="text-[11px] text-slate-500">
                        {opt === 'Komunal Area'
                          ? 'Maks. 75 pax (sesuai layout)'
                          : opt === 'Meeting Room'
                            ? 'Maks. 10 pax'
                            : 'Maks. 85 pax (Komunal + Meeting)'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {(room === 'Komunal Area' || room === 'All Area') && (
                <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <span className="block text-xs font-medium text-slate-700">
                      a. Pilihan Layout Komunal Area *
                    </span>
                    <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                      Classroom maks. 35 · U shape maks. 20 · Hanya kursi maks. 75 pax
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {LAYOUT_OPTIONS.map((lay) => {
                      const layMax = getMaxBookingCapacity(room, lay);
                      const komunalMax = LAYOUT_MAX_PAX[lay];
                      const exceeds =
                        Number.isFinite(parsedParticipantCount) &&
                        parsedParticipantCount > layMax;

                      return (
                        <button
                          key={lay}
                          type="button"
                          onClick={() => handleLayoutSelect(lay)}
                          className={`flex items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
                            layout === lay
                              ? 'border-[#006DB0] bg-sky-50 text-[#006DB0]'
                              : exceeds
                                ? 'border-amber-200 bg-amber-50/40 text-slate-700 hover:bg-amber-50'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <LayoutSchematicIcon layout={lay} />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold leading-snug">
                              {lay}
                            </div>
                            <div
                              className={`mt-0.5 text-[11px] tabular-nums ${
                                exceeds
                                  ? 'font-semibold text-amber-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {room === 'All Area'
                                ? `Maks. ${layMax} pax (${komunalMax} + 10)`
                                : `Maks. ${komunalMax} pax`}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Live Schedule Check Feedback */}
            <div className="mt-4">
              {operationalIssues.length > 0 ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900 space-y-2">
                  <div className="flex items-start gap-2 font-semibold">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                    <div>
                      Tanggal di luar hari operasional reguler:
                      <ul className="mt-1 list-disc pl-4 font-normal">
                        {operationalIssues.map((iss) => (
                          <li key={iss}>{iss}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <a
                    href={buildOutOfHoursWhatsAppUrl(whatsappNumber, startDate)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-semibold text-[#006DB0] underline"
                  >
                    Mau berkegiatan di luar jam operasional? Hubungi pengelola via WhatsApp
                  </a>
                </div>
              ) : !timeRangeValid ? (
                <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <span>Jam selesai pelaksanaan harus lebih akhir dari jam mulai.</span>
                </div>
              ) : conflicts.length > 0 ? (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                  <div>
                    <p className="font-bold">
                      Jadwal Tidak Tersedia (Sudah Terbooking)
                    </p>
                    <p className="mt-0.5">
                      Bertabrakan dengan acara <strong>{conflicts[0].eventName}</strong>{' '}
                      ({conflicts[0].organizationName}) di{' '}
                      <strong>{conflicts[0].room}</strong> pukul{' '}
                      <span className="font-mono">
                        {conflicts[0].startTime}–{conflicts[0].endTime} WIB
                      </span>
                      . Silakan ubah ruangan, tanggal, atau jam.
                    </p>
                  </div>
                </div>
              ) : startDate ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    Ruangan <strong>{room}</strong> tersedia pada tanggal dan jam yang dipilih.
                  </span>
                </div>
              ) : null}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-6">
            <h3 className="font-display text-lg font-bold text-slate-900">
              03. Data Penanggung Jawab &amp; Dokumen Kegiatan
            </h3>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="renterName"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  11. Nama Penyewa / PIC Acara *
                </label>
                <input
                  id="renterName"
                  type="text"
                  required
                  value={renterName}
                  onChange={(e) => setRenterName(e.target.value)}
                  placeholder="Nama lengkap penanggung jawab"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                />
              </div>

              <div>
                <label
                  htmlFor="renterPhone"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  12. No Telepon / WhatsApp Penyewa *
                </label>
                <input
                  id="renterPhone"
                  type="tel"
                  required
                  value={renterPhone}
                  onChange={(e) => setRenterPhone(e.target.value)}
                  placeholder="Contoh: 081234567890"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 tabular-nums placeholder:text-slate-400 focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                />
              </div>

              <div>
                <label
                  htmlFor="renterEmail"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  13. Email Penyewa *
                </label>
                <input
                  id="renterEmail"
                  type="email"
                  required
                  value={renterEmail}
                  onChange={(e) => setRenterEmail(e.target.value)}
                  placeholder="nama@instansi.id"
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                />
              </div>

              <div>
                <label
                  htmlFor="documentUrl"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  14. Dokumen Kegiatan (Link Proposal / TOR) *
                </label>
                <input
                  id="documentUrl"
                  type="text"
                  inputMode="url"
                  required
                  value={documentUrl}
                  onChange={(e) => setDocumentUrl(e.target.value)}
                  placeholder="https://drive.google.com/..."
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Terms & Conditions + Digital Signature + Submit (below Section 03) */}
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-7">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-[#006DB0]" />
            <h3 className="font-display text-lg font-bold text-slate-900">
              Syarat &amp; Ketentuan + Tanda Tangan
            </h3>
          </div>

          <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700 space-y-2.5">
            <p className="font-bold text-slate-900">
              Ketentuan Penggunaan Ruangan Garuda Spark Innovation Hub Malang:
            </p>
            <ol className="list-decimal pl-4 space-y-1.5">
              <li>
                <strong>Kesesuaian Ekosistem:</strong> Seluruh ruangan di Garuda Spark Malang diperuntukkan khusus bagi kegiatan yang berkaitan dengan teknologi, digitalisasi, gim (game), startup, dan bisnis digital.
              </li>
              <li>
                <strong>Pengajuan &amp; Pembatalan:</strong> Permohonan peminjaman ruang khusus diajukan minimal <strong>H-7</strong> sebelum kegiatan dan pembatalan disampaikan minimal <strong>H-3</strong> sebelum pelaksanaan.
              </li>
              <li>
                <strong>Status Persetujuan:</strong> Pengajuan berstatus <em>Need Approval</em> hingga tim GSIH memverifikasi proposal/TOR dan memberikan konfirmasi resmi.
              </li>
              <li>
                <strong>Jam Operasional:</strong> Penggunaan ruangan mengikuti jam operasional reguler Hub (Senin–Jumat, 09.00–18.00 WIB) kecuali telah mendapatkan persetujuan khusus dari tim Garuda Spark Malang.
              </li>
              <li>
                <strong>Wajib Check-in:</strong> Penyewa, penyelenggara/panitia acara, serta seluruh peserta kegiatan wajib melakukan check-in atau registrasi pada platform Garuda Spark.
              </li>
              <li>
                <strong>Fasilitas Meja &amp; Kursi:</strong> Ketersediaan meja dan kursi standar sangat terbatas. Apabila terdapat kebutuhan pengadaan meja dan kursi secara mandiri, silakan mengajukan surat permohonan loading kepada tim Garuda Spark untuk penerbitan surat izin loading in dan loading out.
              </li>
              <li>
                <strong>Alur Loading &amp; Setup:</strong> Proses loading in, setup, dan dismantling barang/dekorasi dilakukan di luar jam operasional atau sesuai izin tim Garuda Spark dengan tetap menjaga jalur evakuasi.
              </li>
              <li>
                <strong>Kebutuhan Kelistrikan:</strong> Garuda Spark menyediakan titik listrik/terminal listrik dalam jumlah terbatas. Penyelenggara disarankan membawa terminal listrik mandiri berstandar SNI demi kenyamanan dan keamanan bersama.
              </li>
              <li>
                <strong>Kebersihan &amp; Pengelolaan Sampah:</strong> Penyelenggara bertanggung jawab penuh atas kebersihan dan pengumpulan segala bentuk sampah di titik yang telah diatur. Untuk volume sampah yang besar terutama dari konsumsi makanan atau minuman, penyelenggara wajib menyediakan trash bag secara mandiri.
              </li>
              <li>
                <strong>Keutuhan Fasilitas &amp; Larangan:</strong> Penyelenggara wajib menjaga keamanan serta keutuhan furnitur dan peralatan (TV/sound/mic). Dilarang merusak fasilitas, menempel ke dinding, mengubah layout tanpa izin, membawa barang berbahaya, atau mengadakan kegiatan politis, perjudian, SARA, maupun pelanggaran hukum.
              </li>
              <li>
                <strong>Penyesuaian Jadwal Prioritas:</strong> Alokasi ruangan dapat diubah sewaktu-waktu apabila terdapat agenda prioritas Garuda Spark Komdigi atau kebutuhan pemeliharaan (maintenance) ruangan dan fasilitas lainnya.
              </li>
            </ol>
            <p className="pt-1 font-medium text-slate-800">
              Seluruh ketentuan dapat dibaca secara detail pada lampiran di bawah ini.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs">
            <button
              type="button"
              onClick={handleOpenSopModal}
              className="inline-flex min-h-[36px] items-center gap-1.5 font-semibold text-[#006DB0] hover:underline"
            >
              <FileText className="h-4 w-4 shrink-0" />
              <span>Baca Detail SOP Penggunaan Ruangan</span>
            </button>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 transition-colors hover:bg-sky-50/40">
            <input
              type="checkbox"
              checked={agreedTerms}
              onChange={(e) => setAgreedTerms(e.target.checked)}
              className="mt-0.5 h-5 w-5 rounded border-slate-300 text-[#006DB0] focus:ring-[#00ADE5]"
            />
            <span className="text-xs sm:text-sm font-medium text-slate-800 leading-snug">
              Saya telah membaca, memahami, dan bersedia mematuhi seluruh Syarat &amp; Ketentuan penggunaan ruangan Garuda Spark Innovation Hub Malang.
            </span>
          </label>

          <SignaturePad
            value={signatureDataUrl}
            onChange={setSignatureDataUrl}
          />

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-900"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={
              submitting ||
              operationalIssues.length > 0 ||
              conflicts.length > 0 ||
              !timeRangeValid ||
              Boolean(capacityIssue)
            }
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#006DB0] px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-[#00588F] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-500 active:scale-[0.99]"
          >
            <Send className="h-4 w-4" />
            <span>
              {submitting
                ? 'Mengirim Pengajuan...'
                : 'Kirim Pengajuan Booking Space'}
            </span>
          </button>

          <div className="flex items-start gap-2 text-[11px] text-slate-500">
            <Info className="h-4 w-4 shrink-0 text-[#00ADE5] mt-0.5" />
            <span>
              Setelah form dikirim, pop-up konfirmasi akan muncul berisi pesan WhatsApp siap kirim ke pengelola agar pengajuan Anda segera diproses.
            </span>
          </div>
        </div>
      </form>

      {sopModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sop-modal-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-sm"
        >
          <div className="flex max-h-[90vh] w-full sm:max-w-3xl flex-col rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6">
              <div>
                <p className="text-xs font-semibold text-[#006DB0]">
                  Garuda Spark Innovation Hub Malang (Lantai 3, MCC)
                </p>
                <h4
                  id="sop-modal-title"
                  className="font-display text-lg sm:text-xl font-bold text-slate-900"
                >
                  SOP &amp; Detail Syarat Ketentuan Penggunaan Ruangan
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSopModalOpen(false)}
                aria-label="Tutup dokumen SOP"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6">
              {loadingSop ? (
                <p className="text-sm text-slate-500 py-8 text-center">
                  Memuat detail dokumen SOP...
                </p>
              ) : (
                <pre className="whitespace-pre-wrap font-sans text-xs sm:text-sm leading-relaxed text-slate-700">
                  {sopContent}
                </pre>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5 sm:px-6 rounded-b-2xl">
              <button
                type="button"
                onClick={() => setSopModalOpen(false)}
                className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-[#006DB0] px-5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#00588F]"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
