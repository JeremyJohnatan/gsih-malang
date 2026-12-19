import type {
  AdminHubSettings,
  BookingRecord,
  BookingStatus,
  EventType,
  LayoutType,
  ParticipantType,
  PicName,
  RoomType,
} from '../types/booking.ts';
import {
  getDayOperationalInfo,
  isValidDateKey,
  toDateKey,
} from '../utils/calendar.ts';

export const VALID_ROOMS: RoomType[] = ['Komunal Area', 'Meeting Room', 'All Area'];
export const VALID_LAYOUTS: LayoutType[] = [
  'Classroom (meja & kursi)',
  'U shape (meja & kursi)',
  'Hanya kursi',
];
export const VALID_EVENT_TYPES: EventType[] = [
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
export const VALID_PICS: PicName[] = ['Frontdesk', 'Fikri', 'Irfan', 'Arga'];
export const VALID_PARTICIPANT_TYPES: ParticipantType[] = [
  'Open for Public',
  'Internal Only',
  'Invitation Only',
];
export const VALID_STATUSES: BookingStatus[] = [
  'Need Approval',
  'Approved',
  'Rejected',
  'Upcoming',
  'Done',
  'Canceled',
];

export interface StoredConfig {
  passcodeHash?: string;
  passcodeSalt?: string;
  sessionSecret?: string;
  settings: AdminHubSettings;
}

export const DEFAULT_MALANG_SPREADSHEET_ID =
  '1Tmr0MDqDu0h7kZo0QRBi2yxLmfUawXQpOr4rIPPhoCo';

export const DEFAULT_SETTINGS: AdminHubSettings = {
  whatsappNumber: '6285113791454',
  googleFormUrl: '',
  googleSheetWebhookUrl: '',
  googleSpreadsheetId: DEFAULT_MALANG_SPREADSHEET_ID,
  operationalHolidayOverrides: [],
  autoResponseTemplate:
    'Halo {nama_penyewa}, pengajuan peminjaman {ruangan} di Garuda Spark Malang untuk kegiatan "{nama_acara}" ({kode_booking}) pada {tanggal} pukul {jam} telah kami terima dan setujui. Selanjutnya silahkan Anda & Tim membaca SOP pada link berikut: s.id/panduanpengguna untuk kenyamanan bersama. Terima kasih, sampai bertemu di Garuda Spark Malang!',
  autoResponseRejectedTemplate:
    'Halo {nama_penyewa}, terima kasih telah mengajukan peminjaman {ruangan} di Garuda Spark Malang untuk kegiatan "{nama_acara}" ({kode_booking}) pada {tanggal} pukul {jam}. Mohon maaf, pengajuan Anda belum dapat kami akomodasi karena ada ketentuan kegiatan yang belum selaras dengan aturan/fokus penggunaan ruang di Garuda Spark Malang. Silakan balas pesan ini bila ingin mengetahui ketentuannya atau mendiskusikan penyesuaian agar kegiatan tetap bisa berjalan. Terima kasih atas pengertiannya',
  autoResponseRescheduleTemplate:
    'Halo {nama_penyewa}, terkait pengajuan peminjaman {ruangan} di Garuda Spark Malang untuk kegiatan "{nama_acara}" ({kode_booking}), slot waktu sebelumnya sudah terisi oleh kegiatan lain sehingga jadwal pelaksanaan kami geser ke {tanggal} pukul {jam}. Mohon konfirmasinya apakah jadwal pengganti tersebut sesuai untuk Anda & Tim. Apabila belum sesuai, silakan lihat jadwal lain yang masih tersedia pada kalender booking kami atau hubungi tim kami kembali. Terima kasih!',
};

export function normalizeLegacyBookingStatus(rawStatus: unknown): BookingStatus {
  const s = String(rawStatus || '').trim();
  if (VALID_STATUSES.includes(s as BookingStatus)) {
    return s as BookingStatus;
  }
  const lower = s.toLowerCase();
  if (lower === 'disetujui') return 'Approved';
  if (lower === 'ditolak') return 'Rejected';
  if (lower === 'cancelled' || lower === 'canceled') return 'Canceled';
  if (lower === 'menunggu konfirmasi' || lower === 'pending') return 'Need Approval';
  return 'Need Approval';
}

export function normalizeSettings(raw?: Partial<AdminHubSettings> | null): AdminHubSettings {
  const merged: AdminHubSettings = {
    ...DEFAULT_SETTINGS,
    ...(raw || {}),
    operationalHolidayOverrides: Array.isArray(raw?.operationalHolidayOverrides)
      ? [...new Set(
          raw.operationalHolidayOverrides.filter(
            (date): date is string => isValidDateKey(date),
          ),
        )].slice(0, 500)
      : [],
  };
  if (merged.googleSpreadsheetId === '1Tmr0MDqDu0h7kZo0QRBi2yxLmfUawXQpOr4rlPPhoCo') {
    merged.googleSpreadsheetId = DEFAULT_MALANG_SPREADSHEET_ID;
  }
  if (merged.whatsappNumber === '6281234567890') {
    merged.whatsappNumber = '6285113791454';
  }
  return merged;
}

function getNextOperationalDays(count: number): string[] {
  const result: string[] = [];
  const now = new Date();
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let guard = 0;
  while (result.length < count && guard < 45) {
    const key = toDateKey(cursor);
    const info = getDayOperationalInfo(key);
    if (info.isOperational) {
      result.push(key);
    }
    cursor.setDate(cursor.getDate() + 1);
    guard += 1;
  }
  return result;
}

export function buildSeedBookings(): BookingRecord[] {
  const days = getNextOperationalDays(7);
  const d0 = days[0] || '2026-11-30';
  const d1 = days[1] || '2026-12-01';
  const d2 = days[2] || '2026-12-02';
  const d3 = days[3] || '2026-12-03';
  const d4 = days[4] || '2026-12-04';

  const sampleSig =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

  return [
    {
      id: 'seed-1',
      bookingCode: 'GSIH-2026-001',
      organizationName: 'Malang AI & Data Community',
      eventName: 'Workshop LLM untuk UMKM Jawa Timur',
      eventType: 'Workshop',
      eventDescription:
        'Pelatihan praktis pemanfaatan kecerdasan buatan untuk otomasi pemasaran dan manajemen stok UMKM Malang Raya.',
      startDate: d0,
      endDate: d0,
      startTime: '09:30',
      endTime: '12:30',
      participantCount: 32,
      picGsih: 'Irfan',
      room: 'Komunal Area',
      layout: 'Classroom (meja & kursi)',
      participantType: 'Open for Public',
      renterName: 'Raka Pratama',
      renterPhone: '081234560011',
      renterEmail: 'raka@malangai.id',
      documentUrl: 'https://drive.google.com/example-tor-llm-umkm',
      agreedTerms: true,
      signatureDataUrl: sampleSig,
      status: 'Approved',
      createdAt: new Date().toISOString(),
      spreadsheetSynced: true,
    },
    {
      id: 'seed-2',
      bookingCode: 'GSIH-2026-002',
      organizationName: 'Nusantara AgriTech',
      eventName: 'Investor Pitch & Client Review Q4',
      eventType: 'FGD',
      eventDescription:
        'Sesi diskusi tertutup bersama mitra koperasi tani dan calon angel investor regional.',
      startDate: d0,
      endDate: d0,
      startTime: '13:30',
      endTime: '15:30',
      participantCount: 8,
      picGsih: 'Fikri',
      room: 'Meeting Room',
      participantType: 'Invitation Only',
      renterName: 'Nadia Kusuma',
      renterPhone: '081355667788',
      renterEmail: 'nadia@nusantaraagritech.co.id',
      documentUrl: 'https://drive.google.com/example-deck-agritech',
      agreedTerms: true,
      signatureDataUrl: sampleSig,
      status: 'Approved',
      createdAt: new Date().toISOString(),
      spreadsheetSynced: true,
    },
    {
      id: 'seed-3',
      bookingCode: 'GSIH-2026-003',
      organizationName: 'Stasion Malang Founders',
      eventName: 'Founder Meetup & Demo Day Preparation',
      eventType: 'Demo Day',
      eventDescription:
        'Latihan presentasi 8 startup binaan inkubator Malang Creative Center sebelum sesi Demo Day.',
      startDate: d1,
      endDate: d1,
      startTime: '14:00',
      endTime: '17:30',
      participantCount: 60,
      picGsih: 'Arga',
      room: 'Komunal Area',
      layout: 'Hanya kursi',
      participantType: 'Open for Public',
      renterName: 'Bagus Wijaya',
      renterPhone: '085611223344',
      renterEmail: 'bagus@stasionmalang.org',
      documentUrl: 'https://drive.google.com/example-proposal-demoday',
      agreedTerms: true,
      signatureDataUrl: sampleSig,
      status: 'Approved',
      createdAt: new Date().toISOString(),
      spreadsheetSynced: true,
    },
    {
      id: 'seed-4',
      bookingCode: 'GSIH-2026-004',
      organizationName: 'Kopi Kode Malang',
      eventName: 'UI/UX Design Systems Talkshow',
      eventType: 'Talkshow',
      eventDescription:
        'Bincang santai seputar implementasi design system lintas tim produk dan front-end.',
      startDate: d2,
      endDate: d2,
      startTime: '10:00',
      endTime: '12:00',
      participantCount: 18,
      picGsih: 'Frontdesk',
      room: 'Komunal Area',
      layout: 'U shape (meja & kursi)',
      participantType: 'Open for Public',
      renterName: 'Sinta Maharani',
      renterPhone: '082233445566',
      renterEmail: 'sinta@kopikode.id',
      documentUrl: 'https://drive.google.com/example-tor-ux',
      agreedTerms: true,
      signatureDataUrl: sampleSig,
      status: 'Need Approval',
      createdAt: new Date().toISOString(),
      spreadsheetSynced: false,
    },
    {
      id: 'seed-5',
      bookingCode: 'GSIH-2026-005',
      organizationName: 'GSIH x MCC Ecosystem',
      eventName: 'Malang Innovation Hackathon Kickoff',
      eventType: 'Hackathon',
      eventDescription:
        'Pembukaan, technical briefing, dan mentoring batch awal Hackathon inovasi kota Malang.',
      startDate: d4,
      endDate: d4,
      startTime: '09:00',
      endTime: '17:00',
      participantCount: 42,
      picGsih: 'Irfan',
      room: 'All Area',
      layout: 'Classroom (meja & kursi)',
      participantType: 'Invitation Only',
      renterName: 'Dimas Adi',
      renterPhone: '081998877665',
      renterEmail: 'dimas@garudaspark.id',
      documentUrl: 'https://drive.google.com/example-hackathon-brief',
      agreedTerms: true,
      signatureDataUrl: sampleSig,
      status: 'Upcoming',
      createdAt: new Date().toISOString(),
      spreadsheetSynced: true,
    },
    {
      id: 'seed-6',
      bookingCode: 'GSIH-2026-006',
      organizationName: 'Bhumi Digital Studio',
      eventName: 'Product Roadmap Alignment',
      eventType: 'Meetup',
      eventDescription: 'Koordinasi sprint Q1 tim engineering dan product design.',
      startDate: d3,
      endDate: d3,
      startTime: '10:00',
      endTime: '12:00',
      participantCount: 7,
      picGsih: 'Frontdesk',
      room: 'Meeting Room',
      participantType: 'Internal Only',
      renterName: 'Yoga Permana',
      renterPhone: '081712345678',
      renterEmail: 'yoga@bhumidigital.id',
      documentUrl: 'https://drive.google.com/example-tor-bhumi',
      agreedTerms: true,
      signatureDataUrl: sampleSig,
      status: 'Approved',
      createdAt: new Date().toISOString(),
      spreadsheetSynced: true,
    },
  ];
}
