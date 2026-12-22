import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type { BookingRecord } from '../types/booking.ts';

export const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/spreadsheets',
];

export const GOOGLE_WORKSPACE_SCOPES = GOOGLE_CALENDAR_SCOPES;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of GOOGLE_CALENDAR_SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({
  prompt: 'select_account consent',
  include_granted_scopes: 'true',
});

let isSigningIn = false;
let cachedAccessToken: string | null = null;
const GOOGLE_TOKEN_STORAGE_KEY = 'gsih-google-access-token';
const GOOGLE_TOKEN_MAX_AGE_MS = 50 * 60 * 1000;

function readCachedGoogleToken(): string | null {
  try {
    const stored = sessionStorage.getItem(GOOGLE_TOKEN_STORAGE_KEY);
    if (!stored) return null;

    const cached = JSON.parse(stored) as { token?: string; storedAt?: number };
    if (
      typeof cached.token !== 'string' ||
      typeof cached.storedAt !== 'number' ||
      cached.storedAt > Date.now() ||
      Date.now() - cached.storedAt >= GOOGLE_TOKEN_MAX_AGE_MS
    ) {
      sessionStorage.removeItem(GOOGLE_TOKEN_STORAGE_KEY);
      return null;
    }

    return cached.token;
  } catch {
    return null;
  }
}

function cacheGoogleToken(token: string): void {
  sessionStorage.setItem(
    GOOGLE_TOKEN_STORAGE_KEY,
    JSON.stringify({ token, storedAt: Date.now() }),
  );
  cachedAccessToken = token;
}

cachedAccessToken = readCachedGoogleToken();

export function clearCachedGoogleToken(): void {
  cachedAccessToken = null;
  sessionStorage.removeItem(GOOGLE_TOKEN_STORAGE_KEY);
}

export function initGoogleCalendarAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function signInGoogleCalendar(): Promise<{
  user: User;
  accessToken: string;
} | null> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Gagal mendapatkan izin akses Google Workspace.');
    }
    cacheGoogleToken(credential.accessToken);
    return { user: result.user, accessToken: credential.accessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleCalendarToken(): string | null {
  return cachedAccessToken;
}

export async function signOutGoogleCalendar(): Promise<void> {
  await auth.signOut();
  clearCachedGoogleToken();
}

function buildEventSummary(booking: BookingRecord): string {
  return `[GSIH Malang] ${booking.eventName} — ${booking.organizationName}`;
}

function buildEventLocation(booking: BookingRecord): string {
  return `${booking.room} · Garuda Spark Innovation Hub Malang, MCC Lantai 3, Jl. Ahmad Yani No.53, Malang`;
}

function buildEventDescription(booking: BookingRecord): string {
  const lines = [
    `Kode Booking: ${booking.bookingCode}`,
    `Penyelenggara: ${booking.organizationName}`,
    `Tipe Event: ${booking.eventType} (${booking.participantType})`,
    `Ruangan: ${booking.room}${booking.layout ? ` · Layout: ${booking.layout}` : ''}`,
    `Estimasi Peserta: ${booking.participantCount} pax`,
    `PIC GSIH: ${booking.picGsih}`,
    `PIC Acara / Penyewa: ${booking.renterName} (${booking.renterPhone})`,
    `Proposal/TOR: ${booking.documentUrl}`,
    '',
    booking.eventDescription,
  ];
  return lines.join('\n');
}

export class GoogleCalendarApiError extends Error {
  activationUrl?: string;
  isServiceDisabled?: boolean;

  constructor(
    message: string,
    options?: { activationUrl?: string; isServiceDisabled?: boolean },
  ) {
    super(message);
    this.name = 'GoogleCalendarApiError';
    this.activationUrl = options?.activationUrl;
    this.isServiceDisabled = options?.isServiceDisabled;
  }
}

export async function createGoogleCalendarEvent(
  accessToken: string,
  booking: BookingRecord,
): Promise<{ id: string; htmlLink: string }> {
  const startHHmm = booking.startTime.slice(0, 5);
  const endHHmm = booking.endTime.slice(0, 5);
  const startDateTime = `${booking.startDate}T${startHHmm}:00+07:00`;
  const endDateTime = `${booking.endDate}T${endHHmm}:00+07:00`;

  const payload: Record<string, unknown> = {
    summary: buildEventSummary(booking),
    location: buildEventLocation(booking),
    description: buildEventDescription(booking),
    start: {
      dateTime: startDateTime,
      timeZone: 'Asia/Jakarta',
    },
    end: {
      dateTime: endDateTime,
      timeZone: 'Asia/Jakarta',
    },
  };

  if (booking.renterEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(booking.renterEmail)) {
    payload.attendees = [
      {
        email: booking.renterEmail,
        displayName: booking.renterName,
      },
    ];
  }

  const res = await fetch(
    'https://www.googleapis.com/calendar/v3/calendars/primary/events',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    },
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (res.status === 401) {
      cachedAccessToken = null;
      throw new GoogleCalendarApiError(
        'Sesi Google Calendar berakhir. Silakan Putuskan lalu Sign in with Google ulang.',
      );
    }

    let apiMessage = '';
    let activationUrl: string | undefined;
    let isServiceDisabled = false;

    if (errText) {
      try {
        const parsed = JSON.parse(errText) as {
          error?: {
            message?: string;
            details?: Array<{
              reason?: string;
              metadata?: { activationUrl?: string };
            }>;
          };
        };
        apiMessage = parsed?.error?.message || '';
        const disabledDetail = parsed?.error?.details?.find(
          (d) => d.reason === 'SERVICE_DISABLED' || d.metadata?.activationUrl,
        );
        if (
          disabledDetail ||
          /calendar-json\.googleapis\.com|has not been used in project|is disabled/i.test(
            apiMessage,
          )
        ) {
          isServiceDisabled = true;
          activationUrl =
            disabledDetail?.metadata?.activationUrl ||
            'https://console.developers.google.com/apis/api/calendar-json.googleapis.com/overview?project=622891922615';
        }
      } catch {
        apiMessage = errText;
      }
    }

    if (isServiceDisabled) {
      throw new GoogleCalendarApiError(
        'Google Calendar API belum diaktifkan di project Google Cloud (622891922615). Aktifkan terlebih dahulu melalui Google Cloud Console, atau gunakan tombol Tambah Manual ke Google Calendar di samping.',
        { activationUrl, isServiceDisabled: true },
      );
    }

    if (/insufficient.*scope|authentication scopes/i.test(apiMessage)) {
      cachedAccessToken = null;
      throw new GoogleCalendarApiError(
        'Izin Google Calendar belum aktif pada sesi login Anda. Klik "Putuskan" lalu "Sign in with Google" dan centang semua izin.',
      );
    }

    throw new GoogleCalendarApiError(
      apiMessage || 'Gagal menambahkan event ke Google Calendar.',
    );
  }

  const created = (await res.json()) as { id?: string; htmlLink?: string };
  if (!created.id || !created.htmlLink) {
    throw new GoogleCalendarApiError('Respons Google Calendar tidak lengkap.');
  }
  return { id: created.id, htmlLink: created.htmlLink };
}

export function buildGoogleCalendarTemplateUrl(booking: BookingRecord): string {
  const startUtc = `${booking.startDate.replaceAll('-', '')}T${booking.startTime.replace(':', '')}00`;
  const endUtc = `${booking.endDate.replaceAll('-', '')}T${booking.endTime.replace(':', '')}00`;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: buildEventSummary(booking),
    dates: `${startUtc}/${endUtc}`,
    ctz: 'Asia/Jakarta',
    location: buildEventLocation(booking),
    details: buildEventDescription(booking),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
