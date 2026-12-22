import crypto from 'node:crypto';
import net from 'node:net';
import express from 'express';
import type {
  AdminHubSettings,
  BookingInput,
  BookingRecord,
  BookingStatus,
  EventType,
  LayoutType,
  ParticipantType,
  PicName,
  PublicBookingSlot,
  RoomType,
} from '../types/booking.ts';
import {
  findConflictingBookings,
  getDateRangeKeys,
  getDayOperationalInfo,
  getMaxBookingCapacity,
  isValidDateKey,
  timeToMinutes,
  toDateKey,
} from '../utils/calendar.ts';
import { evaluatePasscodeStrength } from '../utils/passcode.ts';
import { getIndonesianHolidayCalendar } from './indonesianHolidays.ts';
import {
  DEFAULT_MALANG_SPREADSHEET_ID,
  DEFAULT_SETTINGS,
  type StoredConfig,
  normalizeLegacyBookingStatus,
  VALID_EVENT_TYPES,
  VALID_LAYOUTS,
  VALID_PARTICIPANT_TYPES,
  VALID_PICS,
  VALID_ROOMS,
  VALID_STATUSES,
} from './defaults.ts';
import {
  clearLoginAttempts,
  createBooking,
  deleteBooking,
  getBookingById,
  getBookings,
  getConfig,
  getLoginLockoutRemainingMs,
  getStorageMode,
  markBookingsSheetSynced,
  recordFailedLoginAttempt,
  saveConfig,
  updateBooking,
} from './store.ts';

function getEnvSessionSecret(): string {
  return process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : '';
}

async function resolveSessionSecret(existingConfig?: StoredConfig): Promise<string> {
  const envSecret = getEnvSessionSecret();
  if (envSecret) return envSecret;
  const config = existingConfig ?? (await getConfig());
  return config.sessionSecret || crypto.randomBytes(32).toString('hex');
}

function toPublicSlot(b: BookingRecord): PublicBookingSlot {
  const isPubliclyVisible =
    b.status === 'Approved' || b.status === 'Upcoming' || b.status === 'Done';
  return {
    id: b.id,
    bookingCode: b.bookingCode,
    organizationName: isPubliclyVisible ? b.organizationName : '***',
    eventName: isPubliclyVisible ? b.eventName : '***',
    eventType: b.eventType,
    startDate: b.startDate,
    endDate: b.endDate,
    startTime: b.startTime,
    endTime: b.endTime,
    participantCount: b.participantCount,
    picGsih: b.picGsih,
    room: b.room,
    layout: b.layout,
    participantType: b.participantType,
    status: b.status,
  };
}

function hashPasscode(passcode: string, saltHex: string): string {
  return crypto.scryptSync(passcode, Buffer.from(saltHex, 'hex'), 64).toString('hex');
}

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isEnvPasscodeSet(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

function verifyAdminPasscode(inputPasscode: string, config: StoredConfig): boolean {
  const envPass = process.env.ADMIN_PASSCODE?.trim();
  if (envPass) {
    return timingSafeEqualString(inputPasscode, envPass);
  }
  if (!config.passcodeHash || !config.passcodeSalt) return false;
  const candidateHash = hashPasscode(inputPasscode, config.passcodeSalt);
  return timingSafeEqualString(candidateHash, config.passcodeHash);
}

function createAdminToken(sessionSecret: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: 'pengelola',
      exp: Date.now() + 1000 * 60 * 60 * 12,
    }),
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', sessionSecret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(authHeader: string | undefined, sessionSecret: string): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', sessionSecret)
    .update(payload)
    .digest('base64url');
  if (!timingSafeEqualString(sig, expectedSig)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return (
      decoded.role === 'pengelola' &&
      typeof decoded.exp === 'number' &&
      decoded.exp > Date.now()
    );
  } catch {
    return false;
  }
}

function getClientIpKey(req: express.Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return String(req.ip || req.socket?.remoteAddress || 'unknown');
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  }
  return false;
}

function isAllowedGoogleWebhookUrl(raw: string): boolean {
  if (!raw) return true;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    if (isPrivateOrLoopbackHost(parsed.hostname)) return false;
    return (
      parsed.hostname === 'script.google.com' ||
      parsed.hostname === 'script.googleusercontent.com' ||
      parsed.hostname.endsWith('.googleapis.com')
    );
  } catch {
    return false;
  }
}

function sanitizeCsvCell(value: string | number | boolean | undefined): string {
  const raw = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function mapRoomToSheetSpace(room: RoomType): string {
  if (room === 'Komunal Area') return 'Communal Area';
  if (room === 'Meeting Room') return 'Meeting Room';
  return 'All Area';
}

function toSingleParagraphText(raw: string): string {
  return String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function buildWebhookBookingPayload(
  booking: BookingRecord,
  options?: {
    action?: 'upsert' | 'delete';
    previousEventName?: string;
    previousStartDate?: string;
  },
) {
  const isInternalGsih = /gsih|garuda\s*spark/i.test(booking.organizationName);
  const singleParagraphDescription = toSingleParagraphText(booking.eventDescription);
  return {
    targetSheet: 'Malang',
    action: options?.action || 'upsert',
    bookingCode: booking.bookingCode,
    createdAt: booking.createdAt,
    organizationName: booking.organizationName,
    eventName: booking.eventName,
    eventType: booking.eventType,
    eventDescription: singleParagraphDescription || booking.eventDescription,
    shortDescription: singleParagraphDescription || booking.eventDescription,
    startDate: booking.startDate,
    endDate: booking.endDate,
    startTime: booking.startTime,
    endTime: booking.endTime,
    participantCount: booking.participantCount,
    picGsih: booking.picGsih,
    room: booking.room,
    space: mapRoomToSheetSpace(booking.room),
    place: 'GSIH Malang',
    owning: isInternalGsih ? 'Own' : 'Collab',
    bookForm: 'Done',
    supportGsih: 'Venue',
    layout: booking.layout || '-',
    participantType: booking.participantType,
    renterName: booking.renterName,
    renterPhone: booking.renterPhone,
    renterEmail: booking.renterEmail,
    documentUrl: booking.documentUrl,
    agreedTerms: booking.agreedTerms ? 'Ya' : 'Tidak',
    status: booking.status,
    addToCalendar: Boolean(booking.googleCalendarEventId),
    googleCalendarEventId: booking.googleCalendarEventId || '',
    previousEventName: options?.previousEventName || '',
    previousStartDate: options?.previousStartDate || '',
  };
}

async function postJsonToWebhook(
  webhookUrl: string,
  payload: unknown,
  timeoutMs = 12000,
): Promise<{ ok: boolean; data?: Record<string, unknown> }> {
  if (!webhookUrl || !isAllowedGoogleWebhookUrl(webhookUrl)) {
    return { ok: false };
  }
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) return { ok: false };
    const text = (await res.text()).trim();
    if (!text) return { ok: true };
    if (!text.startsWith('{') && !text.startsWith('[')) {
      return {
        ok: false,
        data: {
          error:
            'Webhook Apps Script mengembalikan halaman HTML bukan JSON. Pastikan saat Deploy Web App memilih "Who has access: Anyone".',
        },
      };
    }
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (parsed && parsed.ok === false) {
        return { ok: false, data: parsed };
      }
      return { ok: true, data: parsed };
    } catch {
      return {
        ok: false,
        data: { error: 'Respons webhook Apps Script tidak berformat JSON yang valid.' },
      };
    }
  } catch {
    return { ok: false };
  }
}

async function forwardBookingToSpreadsheetWebhook(
  webhookUrl: string,
  booking: BookingRecord,
  options?: {
    action?: 'upsert' | 'delete';
    previousEventName?: string;
    previousStartDate?: string;
  },
): Promise<boolean> {
  const result = await postJsonToWebhook(
    webhookUrl,
    buildWebhookBookingPayload(booking, options),
    12000,
  );
  return result.ok;
}

function generateUniqueBookingCode(startDate: string, existing: BookingRecord[]): string {
  const existingCodes = new Set(existing.map((b) => b.bookingCode));
  const prefix = `GSIH-${startDate.replaceAll('-', '')}-`;
  let seq = existing.length + 1;
  while (existingCodes.has(`${prefix}${String(seq).padStart(3, '0')}`)) {
    seq += 1;
  }
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

function asyncHandler(
  fn: (req: express.Request, res: express.Response, next: express.NextFunction) => Promise<void>,
): express.RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

// Row hasil pembacaan sheet Malang dari browser (readMalangSheetEvents di services/googleSheets.ts).
// Didefinisikan ulang di sini supaya server tidak meng-import modul browser (firebase).
interface SheetSyncRow {
  rowNumber: number;
  bookingCode?: string;
  startDate: string;
  endDate: string;
  eventName: string;
  eventDescription?: string;
  status: string;
  eventType: string;
  space: string;
  targetParticipant: number;
  participantType?: string;
  startTime: string;
  endTime: string;
  organizer: string;
  picGsih: string;
  renterName: string;
  renterPhone: string;
  renterEmail: string;
  documentUrl?: string;
}

function matchEnumValue<T extends string>(
  raw: unknown,
  valid: readonly T[],
  fallback: T,
): T {
  const v = String(raw ?? '').trim().toLowerCase();
  return valid.find((x) => x.toLowerCase() === v) ?? fallback;
}

function mapSheetSpaceToRoom(space: unknown): RoomType {
  const s = String(space ?? '').toLowerCase();
  if (s.includes('meeting')) return 'Meeting Room';
  if (s.includes('komunal') || s.includes('communal')) return 'Komunal Area';
  return 'All Area';
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM_RE = /^\d{2}:\d{2}$/;

function isValidSheetSyncRow(row: SheetSyncRow): boolean {
  return (
    row &&
    typeof row.eventName === 'string' &&
    row.eventName.trim() !== '' &&
    ISO_DATE_RE.test(String(row.startDate || '')) &&
    HHMM_RE.test(String(row.startTime || '')) &&
    HHMM_RE.test(String(row.endTime || ''))
  );
}

function normalizeSheetMatchName(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

function normalizeSheetMatchDate(value: unknown): string {
  const raw = String(value ?? '').trim();
  const match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return raw;
  return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
}

function sheetRowToRecord(
  row: SheetSyncRow,
  existing: BookingRecord | null,
  bookingCode: string,
): BookingRecord {
  const base: BookingRecord =
    existing ??
    {
      id: crypto.randomUUID(),
      bookingCode,
      createdAt: new Date().toISOString(),
      organizationName: 'Mitra GSIH Malang',
      eventName: row.eventName,
      eventType: 'Workshop',
      eventDescription: '',
      startDate: row.startDate,
      endDate: row.startDate,
      startTime: row.startTime,
      endTime: row.endTime,
      participantCount: 1,
      picGsih: 'Frontdesk',
      room: 'All Area',
      participantType: 'Open for Public',
      renterName: 'PIC Partner',
      renterPhone: '-',
      renterEmail: 'partner@garudaspark.id',
      documentUrl: '',
      agreedTerms: true,
      signatureDataUrl: '',
      status: 'Need Approval',
      spreadsheetSynced: true,
    };

  const room = mapSheetSpaceToRoom(row.space);
  const startDate = String(row.startDate);
  const endDate =
    ISO_DATE_RE.test(String(row.endDate || '')) && String(row.endDate) >= startDate
      ? String(row.endDate)
      : existing?.endDate ?? startDate;
  const startTime = HHMM_RE.test(String(row.startTime)) ? String(row.startTime) : existing?.startTime ?? '09:00';
  const endTime = HHMM_RE.test(String(row.endTime)) ? String(row.endTime) : existing?.endTime ?? '17:00';

  return {
    ...base,
    bookingCode,
    organizationName: String(row.organizer || '').trim() || base.organizationName,
    eventName: String(row.eventName || '').trim() || base.eventName,
    eventDescription: String(row.eventDescription ?? base.eventDescription),
    eventType: matchEnumValue(row.eventType, VALID_EVENT_TYPES, base.eventType),
    startDate,
    endDate,
    startTime,
    endTime,
    participantCount:
      Number(row.targetParticipant) > 0 ? Number(row.targetParticipant) : base.participantCount,
    picGsih: matchEnumValue(row.picGsih, VALID_PICS, base.picGsih || 'Frontdesk'),
    room,
    layout: room === 'Meeting Room' ? undefined : base.layout,
    participantType: row.participantType
      ? matchEnumValue(row.participantType, VALID_PARTICIPANT_TYPES, base.participantType)
      : base.participantType,
    renterName: String(row.renterName || '').trim() || base.renterName,
    renterPhone: String(row.renterPhone || '').trim() || base.renterPhone,
    renterEmail: String(row.renterEmail || '').trim() || base.renterEmail,
    documentUrl: String(row.documentUrl ?? base.documentUrl),
    status: normalizeLegacyBookingStatus(row.status),
    spreadsheetSynced: true,
  };
}

interface SheetSyncSummary {
  updated: string[];
  created: string[];
  deleted: string[];
  skipped: number;
  totalRows: number;
  bookings: BookingRecord[];
  dryRun?: boolean;
  confirmationRequired?: boolean;
  deletionCount?: number;
  syncedCount?: number;
  error?: string;
}

async function reconcileSheetEvents(
  rawEvents: unknown[],
  options: { dryRun?: boolean; confirmDelete?: boolean } = {},
): Promise<SheetSyncSummary> {
  const inputRows = Array.isArray(rawEvents) ? rawEvents : [];
  console.log(`[sheet-sync] events received: ${inputRows.length}`);

  const bookings = await getBookings();
  if (inputRows.length === 0) {
    return {
      updated: [],
      created: [],
      deleted: [],
      skipped: 0,
      totalRows: 0,
      bookings,
      dryRun: options.dryRun,
      error: 'Sheet tidak memiliki event valid; sinkronisasi dibatalkan tanpa perubahan.',
    };
  }

  const rows = (Array.isArray(rawEvents) ? rawEvents : []).filter(
    (r): r is SheetSyncRow => isValidSheetSyncRow(r as SheetSyncRow),
  );
  const skippedInvalid = inputRows.length - rows.length;
  if (rows.length === 0) {
    return {
      updated: [],
      created: [],
      deleted: [],
      skipped: skippedInvalid,
      totalRows: 0,
      bookings,
      dryRun: options.dryRun,
      error: 'Tidak ada baris sheet valid; sinkronisasi dibatalkan tanpa perubahan.',
    };
  }

  const byCode = new Map(
    bookings.map((b) => [b.bookingCode.trim().toUpperCase(), b] as const),
  );
  const presentBookingIds = new Set<string>();
  const updated: string[] = [];
  const created: string[] = [];
  const plannedUpdates: BookingRecord[] = [];
  const plannedCreates: BookingRecord[] = [];
  let skipped = skippedInvalid;
  const codePool = [...bookings];

  for (const row of rows) {
    const code = String(row.bookingCode || '').trim();
    const codeMatch = code ? byCode.get(code.toUpperCase()) ?? null : null;
    let existing = codeMatch;

    if (existing && presentBookingIds.has(existing.id)) {
      presentBookingIds.add(existing.id);
      skipped += 1;
      continue;
    }

    if (!existing) {
      const fallbackCandidates = bookings.filter(
        (b) =>
          !b.id.startsWith('seed-') &&
          normalizeSheetMatchName(b.eventName) === normalizeSheetMatchName(row.eventName) &&
          normalizeSheetMatchDate(b.startDate) === normalizeSheetMatchDate(row.startDate) &&
          String(b.startTime || '').trim() === String(row.startTime || '').trim(),
      );

      if (fallbackCandidates.length > 1) {
        fallbackCandidates.forEach((b) => presentBookingIds.add(b.id));
        skipped += 1;
        continue;
      }

      if (fallbackCandidates.length === 1) {
        existing = fallbackCandidates[0];
        if (presentBookingIds.has(existing.id)) {
          presentBookingIds.add(existing.id);
          skipped += 1;
          continue;
        }
      }
    }

    if (existing) presentBookingIds.add(existing.id);
    const resolvedCode =
      code ||
      existing?.bookingCode ||
      generateUniqueBookingCode(row.startDate, codePool);
    const record = sheetRowToRecord(row, existing, resolvedCode);
    if (existing) {
      plannedUpdates.push(record);
      updated.push(resolvedCode);
    } else {
      plannedCreates.push(record);
      codePool.push(record);
      created.push(resolvedCode);
    }
  }

  const syncedBookings = bookings.filter(
    (b) => b.spreadsheetSynced === true && !b.id.startsWith('seed-'),
  );
  const deleteCandidates = syncedBookings.filter(
    (b) => !presentBookingIds.has(b.id),
  );
  const deletionThresholdExceeded =
    syncedBookings.length > 0 &&
    deleteCandidates.length / syncedBookings.length > 0.3;
  const confirmationRequired =
    deletionThresholdExceeded && !options.confirmDelete;
  const deleted = deleteCandidates.map((b) => b.bookingCode);

  console.log(
    '[sheet-sync] deletion candidate IDs:',
    JSON.stringify(deleteCandidates.map((b) => b.id)),
  );

  const summary: SheetSyncSummary = {
    updated,
    created,
    deleted,
    skipped,
    totalRows: rows.length,
    bookings,
    dryRun: options.dryRun,
    confirmationRequired,
    deletionCount: deleteCandidates.length,
    syncedCount: syncedBookings.length,
  };

  if (options.dryRun || (confirmationRequired && !options.confirmDelete)) {
    return summary;
  }

  for (const record of plannedUpdates) {
    await updateBooking(record);
  }
  for (const record of plannedCreates) {
    await createBooking(record);
  }
  for (const booking of deleteCandidates) {
    await deleteBooking(booking.id);
  }

  return {
    ...summary,
    bookings: await getBookings(),
  };
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  const requireAdmin: express.RequestHandler = asyncHandler(async (req, res, next) => {
    const secret = await resolveSessionSecret();
    if (!verifyAdminToken(req.headers.authorization, secret)) {
      res.status(401).json({ error: 'Sesi pengelola tidak valid atau sudah berakhir.' });
      return;
    }
    next();
  });

  app.get(
    '/api/health',
    asyncHandler(async (_req, res) => {
      const storage = getStorageMode();
      await getConfig();
      res.json({ ok: true, storage });
    }),
  );

  app.use('/api', (_req, res, next) => {
    if (process.env.VITE_MAINTENANCE_MODE === 'true') {
      res.status(503).json({
        error: 'Layanan sedang dalam perbaikan. Silakan coba kembali nanti.',
      });
      return;
    }
    next();
  });

  app.get(
    '/api/public/overview',
    asyncHandler(async (_req, res) => {
      const [bookings, config, holidayCalendar] = await Promise.all([
        getBookings(),
        getConfig(),
        getIndonesianHolidayCalendar(),
      ]);
      const publicSlots = bookings
        .filter((b) => b.status !== 'Rejected' && b.status !== 'Canceled')
        .map(toPublicSlot);

      res.json({
        slots: publicSlots,
        holidays: holidayCalendar.holidays,
        holidayCalendarSource: holidayCalendar.source,
        operationalHolidayOverrides:
          config.settings.operationalHolidayOverrides || [],
        settings: {
          whatsappNumber: config.settings.whatsappNumber,
          googleFormUrl: config.settings.googleFormUrl,
          autoResponseTemplate: config.settings.autoResponseTemplate,
        },
      });
    }),
  );

  app.post(
    '/api/bookings',
    asyncHandler(async (req, res) => {
      const body = (req.body || {}) as Partial<BookingInput>;

      const organizationName = String(body.organizationName || '').trim();
      const eventName = String(body.eventName || '').trim();
      const eventType = body.eventType as EventType;
      const eventDescription = String(body.eventDescription || '').trim();
      const startDate = String(body.startDate || '').trim();
      const endDate = String(body.endDate || '').trim();
      const startTime = String(body.startTime || '').trim();
      const endTime = String(body.endTime || '').trim();
      const participantCount = Number(body.participantCount);
      const picGsih = body.picGsih as PicName;
      const room = body.room as RoomType;
      const layout = body.layout as LayoutType | undefined;
      const participantType = body.participantType as ParticipantType;
      const renterName = String(body.renterName || '').trim();
      const renterPhone = String(body.renterPhone || '').trim();
      const renterEmail = String(body.renterEmail || '').trim();
      const documentUrl = String(body.documentUrl || '').trim();
      const agreedTerms = Boolean(body.agreedTerms);
      const signatureDataUrl = String(body.signatureDataUrl || '').trim();

      if (!organizationName || organizationName.length > 140) {
        res.status(400).json({ error: 'Nama Organisasi/Komunitas wajib diisi (maks 140 karakter).' });
        return;
      }
      if (!eventName || eventName.length > 160) {
        res.status(400).json({ error: 'Nama Event wajib diisi (maks 160 karakter).' });
        return;
      }
      if (!VALID_EVENT_TYPES.includes(eventType)) {
        res.status(400).json({ error: 'Tipe Event tidak valid.' });
        return;
      }
      if (!eventDescription || eventDescription.length < 3 || eventDescription.length > 2000) {
        res.status(400).json({ error: 'Deskripsi Event wajib diisi minimal 3 karakter.' });
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
        res.status(400).json({ error: 'Format tanggal mulai / selesai tidak valid.' });
        return;
      }
      if (startDate > endDate) {
        res.status(400).json({ error: 'Tanggal mulai tidak boleh melewati tanggal akhir.' });
        return;
      }
      const rangeKeys = getDateRangeKeys(startDate, endDate);
      if (rangeKeys.length === 0 || rangeKeys.length > 14) {
        res.status(400).json({ error: 'Rentang tanggal event maksimal 14 hari per pengajuan.' });
        return;
      }
      const [holidayCalendar, config] = await Promise.all([
        getIndonesianHolidayCalendar(),
        getConfig(),
      ]);
      for (const dayKey of rangeKeys) {
        const opInfo = getDayOperationalInfo(
          dayKey,
          holidayCalendar.holidays,
          config.settings.operationalHolidayOverrides,
        );
        if (!opInfo.isOperational) {
          res.status(400).json({
            error: `Tanggal ${dayKey} bukan hari operasional (${opInfo.reason}). Silakan hubungi pengelola via WhatsApp untuk kegiatan di luar jam operasional.`,
          });
          return;
        }
      }

      if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
        res.status(400).json({ error: 'Format jam pelaksanaan tidak valid.' });
        return;
      }
      const startMin = timeToMinutes(startTime);
      const endMin = timeToMinutes(endTime);
      if (startMin < 9 * 60 || endMin > 18 * 60 || startMin >= endMin) {
        res.status(400).json({
          error: 'Jam operasional reguler adalah 09:00 – 18:00 WIB dan jam selesai harus lebih besar dari jam mulai.',
        });
        return;
      }

      if (!Number.isFinite(participantCount) || participantCount < 1 || participantCount > 200) {
        res.status(400).json({ error: 'Jumlah peserta harus antara 1 sampai 200 orang.' });
        return;
      }
      if (!VALID_PICS.includes(picGsih)) {
        res.status(400).json({ error: 'Pilihan PIC GSIH tidak valid.' });
        return;
      }
      if (!VALID_ROOMS.includes(room)) {
        res.status(400).json({ error: 'Pilihan ruangan tidak valid.' });
        return;
      }
      if (room === 'Komunal Area' || room === 'All Area') {
        if (!layout || !VALID_LAYOUTS.includes(layout)) {
          res.status(400).json({ error: 'Silakan pilih layout ruangan untuk Komunal Area.' });
          return;
        }
      }
      const maxCapacity = getMaxBookingCapacity(
        room,
        room === 'Meeting Room' ? undefined : layout,
      );
      if (participantCount > maxCapacity) {
        res.status(400).json({
          error:
            room === 'Meeting Room'
              ? `Jumlah peserta (${participantCount} pax) melebihi kapasitas maksimal Meeting Room (${maxCapacity} pax).`
              : `Jumlah peserta (${participantCount} pax) melebihi kapasitas maksimal ${room} layout ${layout} (${maxCapacity} pax).`,
        });
        return;
      }
      if (!VALID_PARTICIPANT_TYPES.includes(participantType)) {
        res.status(400).json({ error: 'Jenis peserta tidak valid.' });
        return;
      }
      if (!renterName || renterName.length > 120) {
        res.status(400).json({ error: 'Nama Penyewa wajib diisi.' });
        return;
      }
      if (!renterPhone || renterPhone.replace(/\D/g, '').length < 8) {
        res.status(400).json({ error: 'Nomor Telepon/WhatsApp Penyewa tidak valid.' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(renterEmail)) {
        res.status(400).json({ error: 'Format Email Penyewa tidak valid.' });
        return;
      }
      if (!documentUrl || !isSafeHttpUrl(documentUrl)) {
        res.status(400).json({
          error: 'Link dokumen proposal/TOR kegiatan harus berupa URL valid (http:// atau https://).',
        });
        return;
      }
      if (!agreedTerms) {
        res.status(400).json({
          error: 'Anda wajib menyetujui Syarat & Ketentuan penggunaan ruangan GSIH Malang.',
        });
        return;
      }
      if (!signatureDataUrl.startsWith('data:image/png;base64,') || signatureDataUrl.length < 150) {
        res.status(400).json({
          error: 'Tanda tangan digital di layar wajib diisi sebagai bukti persetujuan.',
        });
        return;
      }

      const existing = await getBookings();
      const conflicts = findConflictingBookings(existing, {
        room,
        startDate,
        endDate,
        startTime,
        endTime,
      });

      if (conflicts.length > 0) {
        const firstConflict = conflicts[0];
        const conflictDetail =
          firstConflict.status === 'Approved'
            ? `acara "${firstConflict.eventName}" (${firstConflict.organizationName})`
            : 'pengajuan lain (***)';
        res.status(409).json({
          error: `Jadwal bentrok dengan ${conflictDetail} di ${firstConflict.room} pukul ${firstConflict.startTime}–${firstConflict.endTime} WIB.`,
        });
        return;
      }

      const bookingCode = generateUniqueBookingCode(startDate, existing);

      let newRecord: BookingRecord = {
        id: crypto.randomUUID(),
        bookingCode,
        organizationName,
        eventName,
        eventType,
        eventDescription,
        startDate,
        endDate,
        startTime,
        endTime,
        participantCount,
        picGsih,
        room,
        layout: room === 'Meeting Room' ? undefined : layout,
        participantType,
        renterName,
        renterPhone,
        renterEmail,
        documentUrl,
        agreedTerms,
        signatureDataUrl,
        status: 'Need Approval',
        createdAt: new Date().toISOString(),
        spreadsheetSynced: false,
      };

      newRecord = await createBooking(newRecord);

      if (config.settings.googleSheetWebhookUrl) {
        const synced = await forwardBookingToSpreadsheetWebhook(
          config.settings.googleSheetWebhookUrl,
          newRecord,
        );
        if (synced) {
          newRecord = await updateBooking({ ...newRecord, spreadsheetSynced: true });
        }
      }

      res.status(201).json({
        booking: newRecord,
        publicSlot: toPublicSlot(newRecord),
      });
    }),
  );

  app.get(
    '/api/admin/status',
    asyncHandler(async (_req, res) => {
      const config = await getConfig();
      const configured =
        isEnvPasscodeSet() || Boolean(config.passcodeHash && config.passcodeSalt);
      res.json({
        configured,
        usingEnvPasscode: isEnvPasscodeSet(),
      });
    }),
  );

  app.post(
    '/api/admin/setup',
    asyncHandler(async (req, res) => {
      if (isEnvPasscodeSet()) {
        res.status(403).json({
          error: 'Passcode pengelola dikelola melalui environment variable server.',
        });
        return;
      }
      const config = await getConfig();
      if (config.passcodeHash && config.passcodeSalt) {
        res.status(409).json({ error: 'Passcode pengelola sudah pernah diatur.' });
        return;
      }
      const passcode = String((req.body || {}).passcode || '');
      const strength = evaluatePasscodeStrength(passcode);
      if (!strength.isValid) {
        res.status(400).json({
          error:
            strength.error ||
            'Passcode terlalu lemah. Gunakan minimal 10 karakter dengan huruf besar, huruf kecil, angka, dan simbol.',
        });
        return;
      }
      const salt = crypto.randomBytes(16).toString('hex');
      config.passcodeSalt = salt;
      config.passcodeHash = hashPasscode(passcode, salt);
      await saveConfig(config);

      const secret = await resolveSessionSecret(config);
      res.json({ token: createAdminToken(secret) });
    }),
  );

  app.post(
    '/api/admin/login',
    asyncHandler(async (req, res) => {
      const ipKey = getClientIpKey(req);
      const remainingMs = await getLoginLockoutRemainingMs(ipKey);
      if (remainingMs > 0) {
        const mins = Math.max(1, Math.ceil(remainingMs / 60000));
        res.status(429).json({
          error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${mins} menit.`,
        });
        return;
      }

      const config = await getConfig();
      const passcode = String((req.body || {}).passcode || '').trim();
      if (!passcode || !verifyAdminPasscode(passcode, config)) {
        const lockedMs = await recordFailedLoginAttempt(ipKey);
        if (lockedMs > 0) {
          res.status(429).json({
            error:
              'Terlalu banyak percobaan login gagal. Akses login dikunci sementara selama 15 menit.',
          });
          return;
        }
        res.status(401).json({ error: 'Passcode pengelola salah.' });
        return;
      }

      await clearLoginAttempts(ipKey);
      const secret = await resolveSessionSecret(config);
      res.json({ token: createAdminToken(secret) });
    }),
  );

  app.post(
    '/api/admin/change-passcode',
    requireAdmin,
    asyncHandler(async (req, res) => {
      if (isEnvPasscodeSet()) {
        res.status(403).json({
          error:
            'Passcode dikelola melalui environment variable ADMIN_PASSCODE pada pengaturan Secrets server.',
        });
        return;
      }
      const body = (req.body || {}) as {
        currentPasscode?: string;
        newPasscode?: string;
      };
      const currentPasscode = String(body.currentPasscode || '');
      const newPasscode = String(body.newPasscode || '');

      const config = await getConfig();
      if (!currentPasscode || !verifyAdminPasscode(currentPasscode, config)) {
        res.status(401).json({ error: 'Passcode saat ini tidak sesuai.' });
        return;
      }
      if (newPasscode === currentPasscode) {
        res.status(400).json({
          error: 'Passcode baru tidak boleh sama dengan passcode sebelumnya.',
        });
        return;
      }
      const strength = evaluatePasscodeStrength(newPasscode);
      if (!strength.isValid) {
        res.status(400).json({
          error:
            strength.error ||
            'Passcode baru terlalu lemah. Gunakan minimal 10 karakter dengan huruf besar, huruf kecil, angka, dan simbol.',
        });
        return;
      }

      const salt = crypto.randomBytes(16).toString('hex');
      config.passcodeSalt = salt;
      config.passcodeHash = hashPasscode(newPasscode, salt);
      await saveConfig(config);

      const secret = await resolveSessionSecret(config);
      res.json({ ok: true, token: createAdminToken(secret) });
    }),
  );

  app.get(
    '/api/admin/bookings',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const bookings = (await getBookings()).sort((a, b) => {
        const timeDiff = (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0);
        if (timeDiff !== 0) return timeDiff;
        return a.bookingCode.localeCompare(b.bookingCode);
      });
      res.json({ bookings });
    }),
  );

  app.post(
    '/api/admin/bookings',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = (req.body || {}) as Partial<BookingInput>;

      const organizationName = String(body.organizationName || '').trim();
      const eventName = String(body.eventName || '').trim();
      const eventType = (body.eventType as EventType) || 'Workshop';
      const eventDescription =
        String(body.eventDescription || '').trim() ||
        'Jadwal khusus disetujui oleh Pengelola GSIH Malang.';
      const startDate = String(body.startDate || '').trim();
      const endDate = String(body.endDate || startDate).trim();
      const startTime = String(body.startTime || '').trim();
      const endTime = String(body.endTime || '').trim();
      const participantCount = Number(body.participantCount) || 10;
      const picGsih = (body.picGsih as PicName) || 'Frontdesk';
      const room = (body.room as RoomType) || 'Komunal Area';
      const layout = body.layout as LayoutType | undefined;
      const participantType =
        (body.participantType as ParticipantType) || 'Open for Public';
      const renterName = String(body.renterName || '').trim();
      const renterPhone = String(body.renterPhone || '').trim();
      const renterEmail =
        String(body.renterEmail || '').trim() || 'pengelola@garudaspark.id';
      const documentUrl =
        String(body.documentUrl || '').trim() || 'https://garudaspark.id';

      if (!organizationName || !eventName) {
        res.status(400).json({ error: 'Nama Organisasi dan Nama Event wajib diisi.' });
        return;
      }
      if (!VALID_EVENT_TYPES.includes(eventType)) {
        res.status(400).json({ error: 'Tipe Event tidak valid.' });
        return;
      }
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
        startDate > endDate
      ) {
        res.status(400).json({ error: 'Rentang tanggal tidak valid.' });
        return;
      }
      if (
        !/^\d{2}:\d{2}$/.test(startTime) ||
        !/^\d{2}:\d{2}$/.test(endTime) ||
        timeToMinutes(startTime) >= timeToMinutes(endTime)
      ) {
        res.status(400).json({ error: 'Jam mulai dan jam selesai tidak valid.' });
        return;
      }
      if (
        !VALID_ROOMS.includes(room) ||
        !VALID_PICS.includes(picGsih) ||
        !VALID_PARTICIPANT_TYPES.includes(participantType)
      ) {
        res.status(400).json({
          error: 'Pilihan ruangan, PIC, atau jenis peserta tidak valid.',
        });
        return;
      }
      const effectiveLayout =
        room === 'Meeting Room' ? undefined : layout || 'Classroom (meja & kursi)';
      const maxCapacity = getMaxBookingCapacity(room, effectiveLayout);
      if (
        !Number.isFinite(participantCount) ||
        participantCount < 1 ||
        participantCount > maxCapacity
      ) {
        res.status(400).json({
          error: `Jumlah peserta harus antara 1 sampai ${maxCapacity} pax untuk ${room}${effectiveLayout ? ` (${effectiveLayout})` : ''}.`,
        });
        return;
      }
      if (!renterName || !renterPhone) {
        res.status(400).json({ error: 'Nama dan No Telepon Penyewa wajib diisi.' });
        return;
      }
      if (!isSafeHttpUrl(documentUrl)) {
        res.status(400).json({
          error: 'Link dokumen harus berupa URL http:// atau https://.',
        });
        return;
      }

      const [existing, config] = await Promise.all([getBookings(), getConfig()]);
      const conflicts = findConflictingBookings(existing, {
        room,
        startDate,
        endDate,
        startTime,
        endTime,
      });
      if (conflicts.length > 0) {
        res.status(409).json({
          error: `Jadwal bentrok dengan "${conflicts[0].eventName}" (${conflicts[0].startTime}–${conflicts[0].endTime} WIB).`,
        });
        return;
      }

      const bookingCode = generateUniqueBookingCode(startDate, existing);
      const placeholderSig =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

      let newRecord: BookingRecord = {
        id: crypto.randomUUID(),
        bookingCode,
        organizationName,
        eventName,
        eventType,
        eventDescription,
        startDate,
        endDate,
        startTime,
        endTime,
        participantCount,
        picGsih,
        room,
        layout: room === 'Meeting Room' ? undefined : layout || 'Classroom (meja & kursi)',
        participantType,
        renterName,
        renterPhone,
        renterEmail,
        documentUrl,
        agreedTerms: true,
        signatureDataUrl: placeholderSig,
        status: 'Approved',
        adminNote: 'Jadwal khusus / luar jam operasional disetujui Pengelola.',
        createdAt: new Date().toISOString(),
        spreadsheetSynced: false,
      };

      newRecord = await createBooking(newRecord);

      if (config.settings.googleSheetWebhookUrl) {
        const synced = await forwardBookingToSpreadsheetWebhook(
          config.settings.googleSheetWebhookUrl,
          newRecord,
        );
        if (synced) {
          newRecord = await updateBooking({ ...newRecord, spreadsheetSynced: true });
        }
      }

      res.status(201).json({ booking: newRecord });
    }),
  );

  app.patch(
    '/api/admin/bookings/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id || '');
      const body = (req.body || {}) as {
        status?: BookingStatus;
        adminNote?: string;
        startDate?: string;
        endDate?: string;
        startTime?: string;
        endTime?: string;
        room?: RoomType;
        layout?: LayoutType;
        picGsih?: PicName;
        googleCalendarEventId?: string;
        googleCalendarHtmlLink?: string;
      };

      const bookings = await getBookings();
      const target = bookings.find((b) => b.id === id);
      if (!target) {
        res.status(404).json({ error: 'Data booking tidak ditemukan.' });
        return;
      }
      const previousEventName = target.eventName;
      const previousStartDate = target.startDate;

      const nextStatus = body.status ?? target.status;
      if (!VALID_STATUSES.includes(nextStatus)) {
        res.status(400).json({ error: 'Status booking tidak valid.' });
        return;
      }

      const nextStartDate =
        body.startDate !== undefined ? String(body.startDate).trim() : target.startDate;
      const nextEndDate =
        body.endDate !== undefined ? String(body.endDate).trim() : target.endDate;
      const nextStartTime =
        body.startTime !== undefined ? String(body.startTime).trim() : target.startTime;
      const nextEndTime =
        body.endTime !== undefined ? String(body.endTime).trim() : target.endTime;
      const nextRoom = body.room ?? target.room;
      const nextPic = body.picGsih ?? target.picGsih;

      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(nextStartDate) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(nextEndDate) ||
        nextStartDate > nextEndDate
      ) {
        res.status(400).json({ error: 'Rentang tanggal penyesuaian tidak valid.' });
        return;
      }
      if (
        !/^\d{2}:\d{2}$/.test(nextStartTime) ||
        !/^\d{2}:\d{2}$/.test(nextEndTime) ||
        timeToMinutes(nextStartTime) >= timeToMinutes(nextEndTime)
      ) {
        res.status(400).json({ error: 'Jam mulai dan jam selesai penyesuaian tidak valid.' });
        return;
      }
      if (!VALID_ROOMS.includes(nextRoom)) {
        res.status(400).json({ error: 'Pilihan ruangan tidak valid.' });
        return;
      }
      if (!VALID_PICS.includes(nextPic)) {
        res.status(400).json({ error: 'Pilihan PIC GSIH tidak valid.' });
        return;
      }

      let nextLayout: LayoutType | undefined = target.layout;
      if (nextRoom === 'Meeting Room') {
        nextLayout = undefined;
      } else if (body.layout !== undefined) {
        if (!VALID_LAYOUTS.includes(body.layout)) {
          res.status(400).json({ error: 'Pilihan layout Komunal Area tidak valid.' });
          return;
        }
        nextLayout = body.layout;
      } else if (!nextLayout) {
        nextLayout = 'Classroom (meja & kursi)';
      }

      if (nextStatus !== 'Rejected' && nextStatus !== 'Canceled') {
        const conflicts = findConflictingBookings(
          bookings,
          {
            room: nextRoom,
            startDate: nextStartDate,
            endDate: nextEndDate,
            startTime: nextStartTime,
            endTime: nextEndTime,
          },
          target.id,
        );
        if (conflicts.length > 0) {
          res.status(409).json({
            error: `Jadwal bentrok dengan "${conflicts[0].eventName}" (${conflicts[0].organizationName}) di ${conflicts[0].room} pukul ${conflicts[0].startTime}–${conflicts[0].endTime} WIB.`,
          });
          return;
        }
      }

      const updatedRecord: BookingRecord = {
        ...target,
        status: nextStatus,
        startDate: nextStartDate,
        endDate: nextEndDate,
        startTime: nextStartTime,
        endTime: nextEndTime,
        room: nextRoom,
        layout: nextLayout,
        picGsih: nextPic,
      };

      if (typeof body.adminNote === 'string') {
        updatedRecord.adminNote = body.adminNote.trim().slice(0, 500);
      }
      if (typeof body.googleCalendarEventId === 'string') {
        updatedRecord.googleCalendarEventId = body.googleCalendarEventId
          .trim()
          .slice(0, 200);
      }
      if (typeof body.googleCalendarHtmlLink === 'string') {
        const link = body.googleCalendarHtmlLink.trim();
        if (!link || (isSafeHttpUrl(link) && link.startsWith('https://'))) {
          updatedRecord.googleCalendarHtmlLink = link;
        }
      }

      const config = await getConfig();
      if (config.settings.googleSheetWebhookUrl) {
        const synced = await forwardBookingToSpreadsheetWebhook(
          config.settings.googleSheetWebhookUrl,
          updatedRecord,
          {
            action: 'upsert',
            previousEventName,
            previousStartDate,
          },
        );
        updatedRecord.spreadsheetSynced = synced;
      }

      const saved = await updateBooking(updatedRecord);
      res.json({ booking: saved });
    }),
  );

  app.delete(
    '/api/admin/bookings/:id',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const id = String(req.params.id || '');
      const target = await getBookingById(id);
      if (!target) {
        res.status(404).json({ error: 'Data booking tidak ditemukan.' });
        return;
      }
      await deleteBooking(id);

      const config = await getConfig();
      if (config.settings.googleSheetWebhookUrl) {
        await forwardBookingToSpreadsheetWebhook(
          config.settings.googleSheetWebhookUrl,
          target,
          { action: 'delete' },
        );
      }

      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/admin/bookings/sync-sheets',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const config = await getConfig();
      const webhookUrl = config.settings.googleSheetWebhookUrl;
      if (!webhookUrl) {
        res.status(400).json({
          error: 'URL Webhook Google Apps Script belum diatur di tab Integrasi & WA.',
        });
        return;
      }
      if (!isAllowedGoogleWebhookUrl(webhookUrl)) {
        res.status(400).json({ error: 'URL Webhook Spreadsheet tidak valid.' });
        return;
      }

      const bookings = await getBookings();
      const websiteBookings = bookings.filter((b) => !b.id.startsWith('seed-'));
      if (websiteBookings.length === 0) {
        res.json({ ok: true, syncedCount: 0, bookings });
        return;
      }

      const result = await postJsonToWebhook(
        webhookUrl,
        {
          targetSheet: 'Malang',
          action: 'batch_upsert',
          bookings: websiteBookings.map((b) =>
            buildWebhookBookingPayload(b, { action: 'upsert' }),
          ),
        },
        25000,
      );

      if (!result.ok) {
        const remoteErr =
          typeof result.data?.error === 'string'
            ? result.data.error
            : 'Gagal mengirim data ke Webhook Google Spreadsheet (pastikan script menargetkan sheet Malang dan di-deploy sebagai Web App).';
        res.status(502).json({ error: remoteErr });
        return;
      }

      const updated = await markBookingsSheetSynced(
        websiteBookings.map((b) => b.id),
      );

      res.json({
        ok: true,
        syncedCount: websiteBookings.length,
        bookings: updated,
      });
    }),
  );

  app.post(
    '/api/admin/bookings/mark-sheet-synced',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = (req.body || {}) as { ids?: string[] };
      const ids = Array.isArray(body.ids)
        ? body.ids.map((id) => String(id))
        : undefined;

      const updated = await markBookingsSheetSynced(ids);
      res.json({ ok: true, bookings: updated });
    }),
  );

  app.post(
    '/api/admin/bookings/sync-from-sheet',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = (req.body || {}) as {
        events?: unknown[];
        dryRun?: boolean;
        confirmDelete?: boolean;
      };
      const summary = await reconcileSheetEvents(body.events ?? [], {
        dryRun: body.dryRun === true,
        confirmDelete: body.confirmDelete === true,
      });
      if (summary.error) {
        res.status(400).json({ ok: false, ...summary });
        return;
      }
      if (summary.confirmationRequired && !summary.dryRun && !body.confirmDelete) {
        res.status(409).json({
          ok: false,
          error: 'Penghapusan melebihi 30% booking tersinkron. Konfirmasi eksplisit diperlukan.',
          ...summary,
        });
        return;
      }
      res.json({ ok: true, ...summary });
    }),
  );

  // Hook masuk dari Google Apps Script di dalam spreadsheet (onEdit/onChange -> kirim ulang isi tab Malang).
  // Diproteksi shared secret (SHEET_HOOK_SECRET), bukan token admin.
  app.post(
    '/api/sheet-hook',
    asyncHandler(async (req, res) => {
      const secret = process.env.SHEET_HOOK_SECRET?.trim() || '';
      if (!secret) {
        res.status(404).json({ error: 'Sheet hook belum dikonfigurasi di server.' });
        return;
      }
      const provided = String(req.headers['x-sheet-hook-secret'] || '');
      if (!timingSafeEqualString(provided, secret)) {
        res.status(403).json({ error: 'Secret sheet hook tidak valid.' });
        return;
      }
      const body = (req.body || {}) as { events?: unknown[] };
      const summary = await reconcileSheetEvents(body.events ?? []);
      if (summary.error) {
        res.status(400).json({ ok: false, ...summary });
        return;
      }
      if (summary.confirmationRequired) {
        console.warn(
          `[sheet-hook] sync blocked: ${summary.deletionCount} of ${summary.syncedCount} synced bookings would be deleted.`,
        );
        res.status(409).json({
          ok: false,
          error: 'Sinkronisasi hook dibatalkan karena kandidat penghapusan melebihi 30%.',
          ...summary,
        });
        return;
      }
      res.json({ ok: true, ...summary });
    }),
  );

  app.get(
    '/api/admin/settings',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const config = await getConfig();
      res.json({ settings: config.settings });
    }),
  );

  app.put(
    '/api/admin/settings',
    requireAdmin,
    asyncHandler(async (req, res) => {
      const body = (req.body || {}) as Partial<AdminHubSettings>;
      const whatsappNumber = String(body.whatsappNumber || '').replace(/\D/g, '');
      const googleFormUrl = String(body.googleFormUrl || '').trim();
      const googleSheetWebhookUrl = String(body.googleSheetWebhookUrl || '').trim();
      const rawSpreadsheetInput = String(body.googleSpreadsheetId || '').trim();
      const sheetIdMatch =
        rawSpreadsheetInput.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/) ||
        rawSpreadsheetInput.match(/\/file\/d\/([a-zA-Z0-9-_]+)/);
      let googleSpreadsheetId = sheetIdMatch
        ? sheetIdMatch[1]
        : rawSpreadsheetInput || DEFAULT_MALANG_SPREADSHEET_ID;
      if (googleSpreadsheetId === '1Tmr0MDqDu0h7kZo0QRBi2yxLmfUawXQpOr4rlPPhoCo') {
        googleSpreadsheetId = DEFAULT_MALANG_SPREADSHEET_ID;
      }
      const autoResponseTemplate = String(body.autoResponseTemplate || '').trim();
      const autoResponseRejectedTemplate =
        String(body.autoResponseRejectedTemplate || '').trim() ||
        DEFAULT_SETTINGS.autoResponseRejectedTemplate;
      const autoResponseRescheduleTemplate =
        String(body.autoResponseRescheduleTemplate || '').trim() ||
        DEFAULT_SETTINGS.autoResponseRescheduleTemplate;
      const rawHolidayOverrides: unknown =
        body.operationalHolidayOverrides;

      if (
        rawHolidayOverrides !== undefined &&
        (!Array.isArray(rawHolidayOverrides) ||
          rawHolidayOverrides.length > 500 ||
          rawHolidayOverrides.some(
            (date) => !isValidDateKey(date),
          ))
      ) {
        res.status(400).json({
          error: 'Daftar pengecualian tanggal merah tidak valid.',
        });
        return;
      }

      if (!whatsappNumber || whatsappNumber.length < 9) {
        res.status(400).json({ error: 'Nomor WhatsApp Pengelola tidak valid.' });
        return;
      }
      if (googleFormUrl && !isSafeHttpUrl(googleFormUrl)) {
        res.status(400).json({
          error: 'URL Google Form harus menggunakan http:// atau https://',
        });
        return;
      }
      if (
        googleSheetWebhookUrl &&
        !isAllowedGoogleWebhookUrl(googleSheetWebhookUrl)
      ) {
        res.status(400).json({
          error:
            'Webhook Spreadsheet harus berupa URL HTTPS script.google.com atau script.googleusercontent.com yang valid.',
        });
        return;
      }
      if (!/^[a-zA-Z0-9-_]{10,120}$/.test(googleSpreadsheetId)) {
        res.status(400).json({ error: 'ID atau URL Google Spreadsheet tidak valid.' });
        return;
      }
      if (!autoResponseTemplate) {
        res.status(400).json({
          error: 'Template auto-respon WhatsApp tidak boleh kosong.',
        });
        return;
      }

      const config = await getConfig();
      const operationalHolidayOverrides =
        rawHolidayOverrides === undefined
          ? config.settings.operationalHolidayOverrides || []
          : [...new Set(rawHolidayOverrides.map((date) => String(date)))];
      config.settings = {
        whatsappNumber,
        googleFormUrl,
        googleSheetWebhookUrl,
        googleSpreadsheetId,
        operationalHolidayOverrides,
        autoResponseTemplate,
        autoResponseRejectedTemplate,
        autoResponseRescheduleTemplate,
      };
      await saveConfig(config);
      res.json({ settings: config.settings });
    }),
  );

  app.get(
    '/api/admin/export.csv',
    requireAdmin,
    asyncHandler(async (_req, res) => {
      const bookings = await getBookings();
      const headers = [
        'Kode Booking',
        'Waktu Pengajuan',
        'Status',
        'Nama Organisasi/Komunitas',
        'Nama Event',
        'Tipe Event',
        'Deskripsi Event',
        'Tanggal Mulai',
        'Tanggal Selesai',
        'Jam Mulai',
        'Jam Selesai',
        'Jumlah Peserta',
        'PIC GSIH',
        'Ruangan',
        'Layout Komunal Area',
        'Jenis Peserta',
        'Nama Penyewa',
        'No Telepon Penyewa',
        'Email Penyewa',
        'Dokumen Proposal/TOR',
        'Setuju T&C',
        'Sinkronisasi Spreadsheet',
      ];

      const rows = bookings.map((b) =>
        [
          b.bookingCode,
          b.createdAt,
          b.status,
          b.organizationName,
          b.eventName,
          b.eventType,
          b.eventDescription,
          b.startDate,
          b.endDate,
          b.startTime,
          b.endTime,
          b.participantCount,
          b.picGsih,
          b.room,
          b.layout || '-',
          b.participantType,
          b.renterName,
          b.renterPhone,
          b.renterEmail,
          b.documentUrl,
          b.agreedTerms ? 'Ya' : 'Tidak',
          b.spreadsheetSynced ? 'Tersinkron' : 'Lokal CSV',
        ]
          .map(sanitizeCsvCell)
          .join(','),
      );

      const csv = `\uFEFF${headers.map(sanitizeCsvCell).join(',')}\n${rows.join('\n')}`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="gsih-malang-bookings-${toDateKey(new Date())}.csv"`,
      );
      res.send(csv);
    }),
  );

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      console.error('API Error:', err);
      const message =
        err instanceof Error ? err.message : 'Terjadi kesalahan pada server.';
      if (!res.headersSent) {
        res.status(500).json({ error: message });
      }
    },
  );

  return app;
}
