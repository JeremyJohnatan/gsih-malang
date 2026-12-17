import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  AdminHubSettings,
  BookingRecord,
  EventType,
  LayoutType,
  ParticipantType,
  PicName,
  RoomType,
} from '../types/booking.ts';
import {
  buildSeedBookings,
  DEFAULT_SETTINGS,
  normalizeLegacyBookingStatus,
  normalizeSettings,
  type StoredConfig,
} from './defaults.ts';

interface BookingRow {
  id: string;
  booking_code: string;
  organization_name: string;
  event_name: string;
  event_type: string;
  event_description: string;
  start_date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  participant_count: number;
  pic_gsih: string;
  room: string;
  layout: string | null;
  participant_type: string;
  renter_name: string;
  renter_phone: string;
  renter_email: string;
  document_url: string;
  agreed_terms: boolean;
  signature_data_url: string;
  status: string;
  admin_note: string | null;
  spreadsheet_synced: boolean;
  google_calendar_event_id: string | null;
  google_calendar_html_link: string | null;
  created_at: string;
}

interface HubConfigRow {
  id: string;
  passcode_hash: string | null;
  passcode_salt: string | null;
  session_secret: string | null;
  settings: Partial<AdminHubSettings> | null;
}

interface LoginAttemptRow {
  ip_key: string;
  failures: number;
  first_attempt_at: number;
  locked_until: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BOOKINGS_FILE = path.join(DATA_DIR, 'bookings.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
const localLoginAttemptMap = new Map<
  string,
  { failures: number; firstAttemptAt: number; lockedUntil: number }
>();

let cachedSupabase: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  );
}

export function getStorageMode(): 'supabase' | 'local-json' {
  return isSupabaseConfigured() ? 'supabase' : 'local-json';
}

function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    if (process.env.VERCEL === '1') {
      throw new Error(
        'SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diatur pada Environment Variables Vercel.',
      );
    }
    return null;
  }
  if (!cachedSupabase) {
    cachedSupabase = createClient(
      process.env.SUPABASE_URL!.trim(),
      process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      },
    );
  }
  return cachedSupabase;
}

function rowToBooking(row: BookingRow): BookingRecord {
  return {
    id: row.id,
    bookingCode: row.booking_code,
    organizationName: row.organization_name,
    eventName: row.event_name,
    eventType: row.event_type as EventType,
    eventDescription: row.event_description,
    startDate: row.start_date,
    endDate: row.end_date,
    startTime: row.start_time,
    endTime: row.end_time,
    participantCount: Number(row.participant_count),
    picGsih: row.pic_gsih as PicName,
    room: row.room as RoomType,
    layout: (row.layout || undefined) as LayoutType | undefined,
    participantType: row.participant_type as ParticipantType,
    renterName: row.renter_name,
    renterPhone: row.renter_phone,
    renterEmail: row.renter_email,
    documentUrl: row.document_url,
    agreedTerms: Boolean(row.agreed_terms),
    signatureDataUrl: row.signature_data_url,
    status: normalizeLegacyBookingStatus(row.status),
    adminNote: row.admin_note || undefined,
    spreadsheetSynced: Boolean(row.spreadsheet_synced),
    googleCalendarEventId: row.google_calendar_event_id || undefined,
    googleCalendarHtmlLink: row.google_calendar_html_link || undefined,
    createdAt: row.created_at,
  };
}

function bookingToRow(booking: BookingRecord): BookingRow {
  return {
    id: booking.id,
    booking_code: booking.bookingCode,
    organization_name: booking.organizationName,
    event_name: booking.eventName,
    event_type: booking.eventType,
    event_description: booking.eventDescription,
    start_date: booking.startDate,
    end_date: booking.endDate,
    start_time: booking.startTime,
    end_time: booking.endTime,
    participant_count: booking.participantCount,
    pic_gsih: booking.picGsih,
    room: booking.room,
    layout: booking.layout ?? null,
    participant_type: booking.participantType,
    renter_name: booking.renterName,
    renter_phone: booking.renterPhone,
    renter_email: booking.renterEmail,
    document_url: booking.documentUrl,
    agreed_terms: booking.agreedTerms,
    signature_data_url: booking.signatureDataUrl,
    status: booking.status,
    admin_note: booking.adminNote ?? null,
    spreadsheet_synced: Boolean(booking.spreadsheetSynced),
    google_calendar_event_id: booking.googleCalendarEventId ?? null,
    google_calendar_html_link: booking.googleCalendarHtmlLink ?? null,
    created_at: booking.createdAt,
  };
}

function ensureLocalDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readLocalBookings(): BookingRecord[] {
  ensureLocalDataDir();
  if (!fs.existsSync(BOOKINGS_FILE)) {
    const seeded = buildSeedBookings();
    fs.writeFileSync(BOOKINGS_FILE, JSON.stringify(seeded, null, 2), 'utf8');
    return seeded;
  }
  try {
    const raw = fs.readFileSync(BOOKINGS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    let migrated = false;
    const normalized = parsed.map((item) => {
      const rec = item as BookingRecord;
      const nextStatus = normalizeLegacyBookingStatus(rec.status);
      if (nextStatus !== rec.status) {
        migrated = true;
        return { ...rec, status: nextStatus };
      }
      return rec;
    });
    if (migrated) {
      fs.writeFileSync(BOOKINGS_FILE, JSON.stringify(normalized, null, 2), 'utf8');
    }
    return normalized;
  } catch {
    return [];
  }
}

function writeLocalBookings(bookings: BookingRecord[]): void {
  ensureLocalDataDir();
  fs.writeFileSync(BOOKINGS_FILE, JSON.stringify(bookings, null, 2), 'utf8');
}

function readLocalConfig(): StoredConfig {
  ensureLocalDataDir();
  if (!fs.existsSync(CONFIG_FILE)) {
    const initial: StoredConfig = {
      sessionSecret: crypto.randomBytes(32).toString('hex'),
      settings: { ...DEFAULT_SETTINGS },
    };
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredConfig>;
    const settings = normalizeSettings(parsed.settings);
    let sessionSecret = parsed.sessionSecret;
    if (!sessionSecret || sessionSecret.length < 32) {
      sessionSecret = crypto.randomBytes(32).toString('hex');
      const updated: StoredConfig = {
        passcodeHash: parsed.passcodeHash,
        passcodeSalt: parsed.passcodeSalt,
        sessionSecret,
        settings,
      };
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(updated, null, 2), 'utf8');
    }
    return {
      passcodeHash: parsed.passcodeHash,
      passcodeSalt: parsed.passcodeSalt,
      sessionSecret,
      settings,
    };
  } catch {
    return {
      sessionSecret: crypto.randomBytes(32).toString('hex'),
      settings: { ...DEFAULT_SETTINGS },
    };
  }
}

function writeLocalConfig(config: StoredConfig): void {
  ensureLocalDataDir();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf8');
}

export async function getBookings(): Promise<BookingRecord[]> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return readLocalBookings();
  }
  const { data, error } = await supabase
    .from('bookings')
    .select('*')
    .order('created_at', { ascending: true });
  if (error) {
    throw new Error(`Supabase getBookings failed: ${error.message}`);
  }
  return ((data || []) as BookingRow[]).map(rowToBooking);
}

export async function getBookingById(id: string): Promise<BookingRecord | null> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return readLocalBookings().find((b) => b.id === id) || null;
  }
  const { data, error } = await supabase
    .from('bookings')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) {
    throw new Error(`Supabase getBookingById failed: ${error.message}`);
  }
  return data ? rowToBooking(data as BookingRow) : null;
}

export async function createBooking(record: BookingRecord): Promise<BookingRecord> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    const existing = readLocalBookings();
    existing.push(record);
    writeLocalBookings(existing);
    return record;
  }
  const { data, error } = await supabase
    .from('bookings')
    .insert(bookingToRow(record))
    .select('*')
    .single();
  if (error) {
    throw new Error(`Supabase createBooking failed: ${error.message}`);
  }
  return rowToBooking(data as BookingRow);
}

export async function updateBooking(record: BookingRecord): Promise<BookingRecord> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    const existing = readLocalBookings();
    const idx = existing.findIndex((b) => b.id === record.id);
    if (idx >= 0) {
      existing[idx] = record;
    } else {
      existing.push(record);
    }
    writeLocalBookings(existing);
    return record;
  }
  const { data, error } = await supabase
    .from('bookings')
    .update(bookingToRow(record))
    .eq('id', record.id)
    .select('*')
    .single();
  if (error) {
    throw new Error(`Supabase updateBooking failed: ${error.message}`);
  }
  return rowToBooking(data as BookingRow);
}

export async function deleteBooking(id: string): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    const existing = readLocalBookings();
    const filtered = existing.filter((b) => b.id !== id);
    if (filtered.length === existing.length) return false;
    writeLocalBookings(filtered);
    return true;
  }
  const { error, count } = await supabase
    .from('bookings')
    .delete({ count: 'exact' })
    .eq('id', id);
  if (error) {
    throw new Error(`Supabase deleteBooking failed: ${error.message}`);
  }
  return (count ?? 0) > 0;
}

export async function markBookingsSheetSynced(ids?: string[]): Promise<BookingRecord[]> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    const idSet = ids ? new Set(ids) : null;
    const bookings = readLocalBookings();
    const updated = bookings.map((b) => {
      const shouldMark = idSet ? idSet.has(b.id) : !b.id.startsWith('seed-');
      return shouldMark ? { ...b, spreadsheetSynced: true } : b;
    });
    writeLocalBookings(updated);
    return updated;
  }

  let query = supabase.from('bookings').update({ spreadsheet_synced: true });
  if (ids && ids.length > 0) {
    query = query.in('id', ids);
  } else {
    query = query.not('id', 'like', 'seed-%');
  }
  const { error } = await query;
  if (error) {
    throw new Error(`Supabase markBookingsSheetSynced failed: ${error.message}`);
  }
  return getBookings();
}

export async function getConfig(): Promise<StoredConfig> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return readLocalConfig();
  }
  const { data, error } = await supabase
    .from('hub_config')
    .select('*')
    .eq('id', 'default')
    .maybeSingle();
  if (error) {
    throw new Error(`Supabase getConfig failed: ${error.message}`);
  }

  if (!data) {
    const initial: StoredConfig = {
      sessionSecret: crypto.randomBytes(32).toString('hex'),
      settings: { ...DEFAULT_SETTINGS },
    };
    await saveConfig(initial);
    return initial;
  }

  const row = data as HubConfigRow;
  const settings = normalizeSettings(row.settings);
  let sessionSecret = row.session_secret || undefined;
  if (!sessionSecret || sessionSecret.length < 32) {
    sessionSecret = crypto.randomBytes(32).toString('hex');
    const updated: StoredConfig = {
      passcodeHash: row.passcode_hash || undefined,
      passcodeSalt: row.passcode_salt || undefined,
      sessionSecret,
      settings,
    };
    await saveConfig(updated);
    return updated;
  }

  return {
    passcodeHash: row.passcode_hash || undefined,
    passcodeSalt: row.passcode_salt || undefined,
    sessionSecret,
    settings,
  };
}

export async function saveConfig(config: StoredConfig): Promise<StoredConfig> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    writeLocalConfig(config);
    return config;
  }
  const { error } = await supabase.from('hub_config').upsert(
    {
      id: 'default',
      passcode_hash: config.passcodeHash ?? null,
      passcode_salt: config.passcodeSalt ?? null,
      session_secret: config.sessionSecret ?? null,
      settings: config.settings,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' },
  );
  if (error) {
    throw new Error(`Supabase saveConfig failed: ${error.message}`);
  }
  return config;
}

export async function getLoginLockoutRemainingMs(ipKey: string): Promise<number> {
  const now = Date.now();
  const supabase = getSupabaseClient();
  if (!supabase) {
    const entry = localLoginAttemptMap.get(ipKey);
    if (!entry) return 0;
    if (entry.lockedUntil > now) return entry.lockedUntil - now;
    if (now - entry.firstAttemptAt > LOGIN_WINDOW_MS) {
      localLoginAttemptMap.delete(ipKey);
    }
    return 0;
  }

  const { data, error } = await supabase
    .from('login_attempts')
    .select('*')
    .eq('ip_key', ipKey)
    .maybeSingle();
  if (error || !data) return 0;

  const entry = data as LoginAttemptRow;
  if (entry.locked_until > now) {
    return entry.locked_until - now;
  }
  if (now - entry.first_attempt_at > LOGIN_WINDOW_MS) {
    await supabase.from('login_attempts').delete().eq('ip_key', ipKey);
  }
  return 0;
}

export async function recordFailedLoginAttempt(ipKey: string): Promise<number> {
  const now = Date.now();
  const supabase = getSupabaseClient();
  if (!supabase) {
    const prev = localLoginAttemptMap.get(ipKey);
    if (!prev || now - prev.firstAttemptAt > LOGIN_WINDOW_MS) {
      localLoginAttemptMap.set(ipKey, {
        failures: 1,
        firstAttemptAt: now,
        lockedUntil: 0,
      });
      return 0;
    }
    const failures = prev.failures + 1;
    const lockedUntil =
      failures >= MAX_LOGIN_ATTEMPTS ? now + LOGIN_LOCKOUT_MS : 0;
    localLoginAttemptMap.set(ipKey, {
      failures,
      firstAttemptAt: prev.firstAttemptAt,
      lockedUntil,
    });
    return lockedUntil > now ? lockedUntil - now : 0;
  }

  const { data } = await supabase
    .from('login_attempts')
    .select('*')
    .eq('ip_key', ipKey)
    .maybeSingle();
  const prev = data as LoginAttemptRow | null;

  if (!prev || now - prev.first_attempt_at > LOGIN_WINDOW_MS) {
    await supabase.from('login_attempts').upsert(
      {
        ip_key: ipKey,
        failures: 1,
        first_attempt_at: now,
        locked_until: 0,
      },
      { onConflict: 'ip_key' },
    );
    return 0;
  }

  const failures = prev.failures + 1;
  const lockedUntil = failures >= MAX_LOGIN_ATTEMPTS ? now + LOGIN_LOCKOUT_MS : 0;
  await supabase.from('login_attempts').upsert(
    {
      ip_key: ipKey,
      failures,
      first_attempt_at: prev.first_attempt_at,
      locked_until: lockedUntil,
    },
    { onConflict: 'ip_key' },
  );
  return lockedUntil > now ? lockedUntil - now : 0;
}

export async function clearLoginAttempts(ipKey: string): Promise<void> {
  const supabase = getSupabaseClient();
  if (!supabase) {
    localLoginAttemptMap.delete(ipKey);
    return;
  }
  await supabase.from('login_attempts').delete().eq('ip_key', ipKey);
}
