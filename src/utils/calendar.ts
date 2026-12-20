import type {
  BookingRecord,
  LayoutType,
  PublicBookingSlot,
  RoomType,
} from '../types/booking.ts';

export const MEETING_ROOM_MAX_PAX = 10;

export const LAYOUT_MAX_PAX: Record<LayoutType, number> = {
  'Classroom (meja & kursi)': 35,
  'U shape (meja & kursi)': 20,
  'Hanya kursi': 75,
};

export function getMaxBookingCapacity(
  room: RoomType,
  layout?: LayoutType,
): number {
  if (room === 'Meeting Room') {
    return MEETING_ROOM_MAX_PAX;
  }
  const komunalMax = layout
    ? LAYOUT_MAX_PAX[layout]
    : LAYOUT_MAX_PAX['Hanya kursi'];
  if (room === 'All Area') {
    return komunalMax + MEETING_ROOM_MAX_PAX;
  }
  return komunalMax;
}

export const OPERATIONAL_START_HOUR = 9;
export const OPERATIONAL_END_HOUR = 18;

export const OPERATIONAL_TIME_OPTIONS: string[] = [
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '12:00',
  '12:30',
  '13:00',
  '13:30',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
  '16:30',
  '17:00',
  '17:30',
  '18:00',
];

export const HOURLY_TIMELINE_SLOTS: { start: string; end: string }[] = [
  { start: '09:00', end: '10:00' },
  { start: '10:00', end: '11:00' },
  { start: '11:00', end: '12:00' },
  { start: '12:00', end: '13:00' },
  { start: '13:00', end: '14:00' },
  { start: '14:00', end: '15:00' },
  { start: '15:00', end: '16:00' },
  { start: '16:00', end: '17:00' },
  { start: '17:00', end: '18:00' },
];

export const TANGGAL_MERAH_2026: Record<string, string> = {
  '2026-01-01': 'Tahun Baru 2026 Masehi',
  '2026-01-16': 'Isra Mikraj Nabi Muhammad SAW',
  '2026-02-17': 'Tahun Baru Imlek 2577 Kongzili',
  '2026-03-19': 'Hari Suci Nyepi Tahun Baru Saka 1948',
  '2026-03-20': 'Hari Raya Idulfitri 1447 H',
  '2026-03-21': 'Hari Raya Idulfitri 1447 H',
  '2026-04-03': 'Wafat Yesus Kristus',
  '2026-05-01': 'Hari Buruh Internasional',
  '2026-05-14': 'Kenaikan Yesus Kristus',
  '2026-05-27': 'Hari Raya Iduladha 1447 H',
  '2026-05-31': 'Hari Raya Waisak 2570 BE',
  '2026-06-01': 'Hari Lahir Pancasila',
  '2026-06-16': 'Tahun Baru Islam 1448 H',
  '2026-08-17': 'Hari Kemerdekaan Republik Indonesia',
  '2026-08-25': 'Maulid Nabi Muhammad SAW',
  '2026-12-25': 'Hari Raya Natal',
};

export const TANGGAL_MERAH_2027: Record<string, string> = {
  '2027-01-01': 'Tahun Baru 2027 Masehi',
};

export const FALLBACK_HOLIDAYS: Record<string, string> = {
  ...TANGGAL_MERAH_2026,
  ...TANGGAL_MERAH_2027,
};

export type HolidayCalendar = Record<string, string>;

export const INDONESIAN_DAYS = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

export const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseDateKey(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatIndonesianDate(dateStr: string): string {
  if (!dateStr) return '-';
  const d = parseDateKey(dateStr);
  const dayName = INDONESIAN_DAYS[d.getDay()];
  const monthName = INDONESIAN_MONTHS[d.getMonth()];
  return `${dayName}, ${d.getDate()} ${monthName} ${d.getFullYear()}`;
}

export function formatShortDate(dateStr: string): string {
  if (!dateStr) return '-';
  const d = parseDateKey(dateStr);
  const monthName = INDONESIAN_MONTHS[d.getMonth()]?.slice(0, 3) || '';
  return `${d.getDate()} ${monthName} ${d.getFullYear()}`;
}

export function formatSubmittedTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '-';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms));
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const monthShort = INDONESIAN_MONTHS[(Number(map.month) || 1) - 1]?.slice(0, 3) || '';
  return `${map.day} ${monthShort}, ${map.hour}:${map.minute} WIB`;
}

export function getDayOperationalInfo(
  dateStr: string,
  holidays: HolidayCalendar = FALLBACK_HOLIDAYS,
  operationalHolidayOverrides: readonly string[] = [],
): {
  isOperational: boolean;
  reason?: string;
  isWeekend: boolean;
  holidayName?: string;
} {
  const d = parseDateKey(dateStr);
  const day = d.getDay();
  const isWeekend = day === 0 || day === 6;
  const holidayName = operationalHolidayOverrides.includes(dateStr)
    ? undefined
    : holidays[dateStr];

  if (holidayName) {
    return {
      isOperational: false,
      isWeekend,
      holidayName,
      reason: `Tanggal Merah: ${holidayName}`,
    };
  }
  if (isWeekend) {
    return {
      isOperational: false,
      isWeekend: true,
      reason: 'Sabtu & Minggu merupakan hari libur operasional Hub.',
    };
  }
  return { isOperational: true, isWeekend: false };
}

export function timeToMinutes(timeStr: string): number {
  const [hh, mm] = timeStr.split(':').map(Number);
  return (hh || 0) * 60 + (mm || 0);
}

export function roomsConflict(roomA: RoomType, roomB: RoomType): boolean {
  if (roomA === 'All Area' || roomB === 'All Area') return true;
  return roomA === roomB;
}

export function datesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
): boolean {
  return startA <= endB && startB <= endA;
}

export function timesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
): boolean {
  return timeToMinutes(startA) < timeToMinutes(endB) && timeToMinutes(startB) < timeToMinutes(endA);
}

export function findConflictingBookings<
  T extends Pick<
    PublicBookingSlot,
    'id' | 'room' | 'startDate' | 'endDate' | 'startTime' | 'endTime' | 'status' | 'eventName' | 'organizationName'
  >,
>(
  bookings: T[],
  candidate: {
    room: RoomType;
    startDate: string;
    endDate: string;
    startTime: string;
    endTime: string;
  },
  ignoreBookingId?: string,
): T[] {
  if (!candidate.startDate || !candidate.endDate || !candidate.startTime || !candidate.endTime) {
    return [];
  }
  return bookings.filter((b) => {
    if (b.id === ignoreBookingId) return false;
    if (b.status === 'Rejected' || b.status === 'Canceled') return false;
    if (!roomsConflict(b.room, candidate.room)) return false;
    if (!datesOverlap(b.startDate, b.endDate, candidate.startDate, candidate.endDate)) return false;
    return timesOverlap(b.startTime, b.endTime, candidate.startTime, candidate.endTime);
  });
}

export function getDateRangeKeys(startDate: string, endDate: string): string[] {
  const result: string[] = [];
  if (!startDate || !endDate || startDate > endDate) return result;
  const cursor = parseDateKey(startDate);
  const end = parseDateKey(endDate);
  let guard = 0;
  while (cursor <= end && guard < 31) {
    result.push(toDateKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
    guard += 1;
  }
  return result;
}

export function normalizePhoneForWhatsApp(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '6285113791454';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return `62${digits}`;
}

export function buildBookingWhatsAppMessage(booking: BookingRecord): string {
  const dateDisplay =
    booking.startDate === booking.endDate
      ? formatIndonesianDate(booking.startDate)
      : `${formatIndonesianDate(booking.startDate)} s/d ${formatIndonesianDate(booking.endDate)}`;

  const roomDetail =
    booking.layout && (booking.room === 'Komunal Area' || booking.room === 'All Area')
      ? `${booking.room} (Layout: ${booking.layout})`
      : booking.room;

  return [
    `Halo Tim Pengelola Garuda Spark Innovation Hub Malang,`,
    `Saya telah mengisi form pengajuan peminjaman ruangan melalui Calendar Innovation Hub GSIH. Berikut detail pengajuan saya:`,
    ``,
    `Kode Booking: ${booking.bookingCode}`,
    `Nama Penyewa: ${booking.renterName}`,
    `Asal Instansi/Komunitas: ${booking.organizationName}`,
    `Nama Acara: ${booking.eventName}`,
    `Diselenggarakan oleh: ${booking.organizationName}`,
    `Ruangan yang Diajukan: ${roomDetail}`,
    `Hari & Tanggal: ${dateDisplay}`,
    `Jam Pelaksanaan: ${booking.startTime} - ${booking.endTime} WIB`,
    `Estimasi Peserta: ${booking.participantCount} orang (${booking.participantType})`,
    `PIC GSIH: ${booking.picGsih}`,
    `Dokumen Proposal/TOR: ${booking.documentUrl}`,
    ``,
    `Saya juga telah menyetujui Syarat & Ketentuan serta menandatangani persetujuan secara digital. Mohon konfirmasi ketersediaan dan persetujuan ruangan ini. Terima kasih!`,
  ].join('\n');
}

export function buildOutOfHoursWhatsAppUrl(
  pengelolaPhone: string,
  selectedDate?: string,
): string {
  const dateText = selectedDate
    ? ` pada tanggal ${formatIndonesianDate(selectedDate)}`
    : '';
  const text = [
    `Halo Pengelola Garuda Spark Innovation Hub Malang,`,
    `Saya ingin menanyakan kemungkinan penggunaan ruangan di luar jam operasional reguler (Senin–Jumat 09:00–18:00 WIB)${dateText}.`,
    `Mohon informasi prosedur dan ketersediaannya. Terima kasih.`,
  ].join('\n');

  return `https://wa.me/${normalizePhoneForWhatsApp(pengelolaPhone)}?text=${encodeURIComponent(text)}`;
}

export function buildAutoResponseMessage(
  booking: Pick<
    BookingRecord,
    | 'renterName'
    | 'eventName'
    | 'organizationName'
    | 'bookingCode'
    | 'room'
    | 'startDate'
    | 'startTime'
    | 'endTime'
  > & { endDate?: string },
  template: string,
): string {
  const dateText =
    booking.endDate && booking.endDate !== booking.startDate
      ? `${formatIndonesianDate(booking.startDate)} s/d ${formatIndonesianDate(booking.endDate)}`
      : formatIndonesianDate(booking.startDate);

  return String(template || '')
    .replaceAll('{nama_penyewa}', booking.renterName || '')
    .replaceAll('{nama_acara}', booking.eventName || '')
    .replaceAll('{instansi}', booking.organizationName || '')
    .replaceAll('{kode_booking}', booking.bookingCode || '')
    .replaceAll('{ruangan}', booking.room || '')
    .replaceAll('{tanggal}', dateText)
    .replaceAll('{jam}', `${booking.startTime} - ${booking.endTime} WIB`);
}
