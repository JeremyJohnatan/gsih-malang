import type { BookingRecord } from '../types/booking.ts';
import { clearCachedGoogleToken } from './googleCalendar.ts';

export const DEFAULT_MALANG_SPREADSHEET_ID =
  '1Tmr0MDqDu0h7kZo0QRBi2yxLmfUawXQpOr4rIPPhoCo';
export const TARGET_SHEET_NAME = 'Malang';
export const AUTHORIZED_MALANG_SHEET_EMAILS = [
  'irfan@garudaspark.id',
  'arga@garudaspark.id',
  'fikri@garudaspark.id',
  'garudasparkmlg@gmail.com',
] as const;

export interface ParsedMalangSheetRow {
  rowNumber: number;
  bookingCode?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  eventName: string;
  eventDescription?: string;
  addToCalendar: boolean;
  status: string;
  eventType: string;
  owning: string;
  place: string;
  space: string;
  targetParticipant: number;
  participantType?: string;
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  organizer: string;
  picGsih: string;
  renterName: string;
  renterPhone: string;
  renterEmail: string;
  documentUrl?: string;
}

export interface MalangSheetReadResult {
  spreadsheetId: string;
  spreadsheetTitle: string;
  sheetName: string;
  totalDataRows: number;
  skippedExternalCount: number;
  events: ParsedMalangSheetRow[];
}

export function extractSpreadsheetId(rawInput?: string): string {
  const cleaned = String(rawInput || '').trim();
  if (!cleaned || cleaned === '1Tmr0MDqDu0h7kZo0QRBi2yxLmfUawXQpOr4rlPPhoCo') {
    return DEFAULT_MALANG_SPREADSHEET_ID;
  }
  const sheetMatch = cleaned.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (sheetMatch && sheetMatch[1]) {
    return sheetMatch[1] === '1Tmr0MDqDu0h7kZo0QRBi2yxLmfUawXQpOr4rlPPhoCo'
      ? DEFAULT_MALANG_SPREADSHEET_ID
      : sheetMatch[1];
  }
  const driveMatch = cleaned.match(/\/file\/d\/([a-zA-Z0-9-_]+)/);
  if (driveMatch && driveMatch[1]) return driveMatch[1];
  return cleaned;
}

function normalizeHeader(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  januari: 1,
  feb: 2,
  february: 2,
  februari: 2,
  mar: 3,
  march: 3,
  maret: 3,
  apr: 4,
  april: 4,
  may: 5,
  mei: 5,
  jun: 6,
  june: 6,
  juni: 6,
  jul: 7,
  july: 7,
  juli: 7,
  aug: 8,
  august: 8,
  agustus: 8,
  agt: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  okt: 10,
  oktober: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
  des: 12,
  desember: 12,
};

export function parseSheetDateToIso(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';

  // YYYY-MM-DD
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // 8-Aug-2026 or 8 Aug 2026 or 08-August-2026
  const dmyText = s.match(/^(\d{1,2})[\s\-/]+([a-zA-Z]+)[\s\-/,]+(\d{4})$/);
  if (dmyText) {
    const day = Number(dmyText[1]);
    const month = MONTH_MAP[dmyText[2].toLowerCase()];
    const year = Number(dmyText[3]);
    if (day >= 1 && day <= 31 && month && year >= 2000) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // Aug 8, 2026
  const mdyText = s.match(/^([a-zA-Z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (mdyText) {
    const month = MONTH_MAP[mdyText[1].toLowerCase()];
    const day = Number(mdyText[2]);
    const year = Number(mdyText[3]);
    if (day >= 1 && day <= 31 && month && year >= 2000) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or M/D/YYYY
  const slashMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    let day = p1;
    let month = p2;
    if (p2 > 12 && p1 <= 12) {
      // M/D/YYYY (Google Sheets US format, e.g. 8/26/2026)
      month = p1;
      day = p2;
    } else if (p1 > 12 && p2 <= 12) {
      // D/M/YYYY
      day = p1;
      month = p2;
    }
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return '';
}

export function parseSheetTimeToHHmm(raw: unknown): string {
  const s = String(raw ?? '').replace(/\s*WIB$/i, '').trim();
  if (!s) return '';

  const match = s.match(/^(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*(AM|PM)?$/i);
  if (!match) return '';

  let hh = Number(match[1]);
  const mm = Number(match[2]);
  const ampm = (match[3] || '').toUpperCase();

  if (ampm === 'PM' && hh < 12) hh += 12;
  if (ampm === 'AM' && hh === 12) hh = 0;

  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return '';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function buildHeaderIndexMap(headerRow: unknown[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (let i = 0; i < headerRow.length; i += 1) {
    const key = normalizeHeader(headerRow[i]);
    if (key) map[key] = i;
  }
  return map;
}

function getCell(row: unknown[], headers: Record<string, number>, key: string): string {
  const idx = headers[key];
  if (idx === undefined || idx < 0 || idx >= row.length) return '';
  return String(row[idx] ?? '').trim();
}

function findHeaderColByAliases(
  headers: Record<string, number>,
  aliases: string[],
): number | undefined {
  for (const alias of aliases) {
    const idx = headers[alias];
    if (idx !== undefined) return idx;
  }
  return undefined;
}

function getCellByAliases(
  row: unknown[],
  headers: Record<string, number>,
  aliases: string[],
): string {
  const idx = findHeaderColByAliases(headers, aliases);
  if (idx === undefined || idx < 0 || idx >= row.length) return '';
  return String(row[idx] ?? '').trim();
}

function toSingleParagraphText(raw: string): string {
  return String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const DESCRIPTION_HEADER_ALIASES = [
  'short description (1 paragraph)',
  'short description',
  'deskripsi event',
  'event description',
  'description',
];

const PARTICIPANT_TYPE_HEADER_ALIASES = [
  'jenis peserta',
  'participant type',
  'target audience',
];

const DOCUMENT_LINK_HEADER_ALIASES = [
  'document/tor link',
  'document / tor link',
  'document/tor',
  'tor link',
  'document link',
  'link proposal/tor',
  'dokumen kegiatan (link proposal/tor)',
  'dokumen kegiatan',
  'proposal/tor',
];

async function extractGoogleApiErrorMessage(res: Response, fallback: string): Promise<string> {
  const errText = await res.text().catch(() => '');
  if (!errText) return fallback;
  try {
    const parsed = JSON.parse(errText) as { error?: { message?: string } };
    if (parsed?.error?.message) return parsed.error.message;
  } catch {
    // ignore
  }
  return errText;
}

function findHeaderRowIndex(rows: unknown[][]): number {
  const limit = Math.min(rows.length, 10);
  for (let i = 0; i < limit; i += 1) {
    const map = buildHeaderIndexMap(rows[i] || []);
    if (map['event name'] !== undefined && map['date start'] !== undefined) {
      return i;
    }
  }
  return 0;
}

function formatSheetRangePrefix(sheetTitle: string): string {
  if (/^[A-Za-z0-9_]+$/.test(sheetTitle)) {
    return sheetTitle;
  }
  return `'${sheetTitle.replace(/'/g, "''")}'`;
}

async function verifyMalangSheetExists(
  accessToken: string,
  spreadsheetId: string,
): Promise<{ title: string; actualSheetTitle: string }> {
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title,sheets.properties(sheetId,title)`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );

  if (metaRes.status === 401) {
    clearCachedGoogleToken();
    throw new Error('Sesi Google Sheets berakhir. Silakan Sign in with Google ulang.');
  }
  if (!metaRes.ok) {
    const rawMsg = await extractGoogleApiErrorMessage(
      metaRes,
      'Gagal mengakses Google Spreadsheet. Pastikan akun Google yang masuk memiliki akses ke file Spreadsheet tersebut.',
    );
    if (metaRes.status === 403 && !/insufficient.*scope|authentication scopes|has not been used in project|disabled/i.test(rawMsg)) {
      throw new Error(
        `Akun Google yang login belum memiliki izin akses ke Google Spreadsheet ini. Pastikan file Spreadsheet sudah di-share sebagai Editor ke email pengelola (${AUTHORIZED_MALANG_SHEET_EMAILS.join(', ')}).`,
      );
    }
    if (metaRes.status === 404) {
      throw new Error(
        `Spreadsheet ID "${spreadsheetId}" tidak ditemukan atau akun Google yang login tidak memiliki izin akses ke file tersebut. Pastikan Anda login dengan salah satu email pengelola yang sudah diberi akses Editor (${AUTHORIZED_MALANG_SHEET_EMAILS.join(', ')}) dan ID/link spreadsheet sudah sesuai.`,
      );
    }
    if (/insufficient.*scope|authentication scopes/i.test(rawMsg)) {
      clearCachedGoogleToken();
      throw new Error(
        'Izin Google Sheets belum aktif pada sesi Google Anda. Klik "Putuskan" lalu klik "Sign in with Google" dan centang izin Google Sheets.',
      );
    }
    if (/has not been used in project|disabled/i.test(rawMsg)) {
      throw new Error(
        `Google Sheets API belum aktif di project Google Cloud: ${rawMsg}`,
      );
    }
    throw new Error(rawMsg);
  }

  const meta = (await metaRes.json()) as {
    properties?: { title?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };

  const sheetsList = meta.sheets || [];
  const exactMatch = sheetsList.find(
    (s) => s.properties?.title === TARGET_SHEET_NAME,
  );
  const trimmedMatch = sheetsList.find(
    (s) =>
      String(s.properties?.title || '')
        .trim()
        .toLowerCase() === TARGET_SHEET_NAME.toLowerCase(),
  );

  const matched = exactMatch || trimmedMatch;
  if (!matched?.properties?.title) {
    const available = sheetsList
      .map((s) => s.properties?.title)
      .filter(Boolean)
      .join(', ');
    throw new Error(
      `Tab sheet ${TARGET_SHEET_NAME} tidak ditemukan di spreadsheet ini.${available ? ` Tab yang tersedia: ${available}.` : ''}`,
    );
  }

  return {
    title: meta.properties?.title || 'Google Spreadsheet',
    actualSheetTitle: matched.properties.title,
  };
}

export async function readMalangSheetEvents(
  accessToken: string,
  spreadsheetIdOrUrl?: string,
): Promise<MalangSheetReadResult> {
  const spreadsheetId = extractSpreadsheetId(spreadsheetIdOrUrl);
  const { title, actualSheetTitle } = await verifyMalangSheetExists(
    accessToken,
    spreadsheetId,
  );

  const range = encodeURIComponent(`${formatSheetRangePrefix(actualSheetTitle)}!A1:AZ2500`);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}?valueRenderOption=FORMATTED_VALUE`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );

  if (res.status === 401) {
    clearCachedGoogleToken();
    throw new Error('Sesi Google Sheets berakhir. Silakan Sign in with Google ulang.');
  }
  if (!res.ok) {
    const msg = await extractGoogleApiErrorMessage(
      res,
      `Gagal membaca data dari sheet "${actualSheetTitle}".`,
    );
    throw new Error(msg);
  }

  const data = (await res.json()) as { values?: unknown[][] };
  const rows = Array.isArray(data.values) ? data.values : [];
  if (rows.length === 0) {
    return {
      spreadsheetId,
      spreadsheetTitle: title,
      sheetName: actualSheetTitle,
      totalDataRows: 0,
      skippedExternalCount: 0,
      events: [],
    };
  }

  const headerRowIdx = findHeaderRowIndex(rows);
  const headers = buildHeaderIndexMap(rows[headerRowIdx] || []);
  const events: ParsedMalangSheetRow[] = [];
  let totalDataRows = 0;
  let skippedExternalCount = 0;

  for (let i = headerRowIdx + 1; i < rows.length; i += 1) {
    const row = rows[i] || [];
    const eventName = getCell(row, headers, 'event name');
    const startDate = parseSheetDateToIso(getCell(row, headers, 'date start'));
    if (!eventName || !startDate) continue;

    totalDataRows += 1;

    const place = getCell(row, headers, 'place');
    const space = getCell(row, headers, 'space');
    const placeLower = place.toLowerCase();
    const spaceLower = space.toLowerCase();
    const isExternalPlace =
      placeLower.includes('external') ||
      (placeLower !== '' && !placeLower.includes('malang') && !placeLower.includes('gsih'));
    if (isExternalPlace || spaceLower.includes('external')) {
      skippedExternalCount += 1;
      continue;
    }

    const endDate =
      parseSheetDateToIso(getCell(row, headers, 'date end')) || startDate;
    const startTime =
      parseSheetTimeToHHmm(
        getCell(row, headers, 'time start (wib)') || getCell(row, headers, 'time start'),
      ) || '09:00';
    const rawEndTime = parseSheetTimeToHHmm(
      getCell(row, headers, 'time end (wib)') || getCell(row, headers, 'time end'),
    );
    let endTime = rawEndTime || '17:00';
    if (endTime <= startTime) {
      const [sh, sm] = startTime.split(':').map(Number);
      const nextMins = Math.min(23 * 60 + 59, (sh || 9) * 60 + (sm || 0) + 120);
      endTime = `${String(Math.floor(nextMins / 60)).padStart(2, '0')}:${String(nextMins % 60).padStart(2, '0')}`;
    }
    const addToCalRaw = getCell(row, headers, 'add to calendar').toLowerCase();

    events.push({
      rowNumber: i + 1,
      bookingCode:
        getCell(row, headers, 'booking code') ||
        getCell(row, headers, 'kode booking') ||
        undefined,
      startDate,
      endDate: endDate >= startDate ? endDate : startDate,
      eventName,
      eventDescription:
        getCellByAliases(row, headers, DESCRIPTION_HEADER_ALIASES) || undefined,
      addToCalendar: addToCalRaw === 'true' || addToCalRaw === 'yes',
      status: getCell(row, headers, 'status') || 'Done',
      eventType: getCell(row, headers, 'type of event') || 'Workshop',
      owning: getCell(row, headers, 'owning') || 'Collab',
      place: place || 'GSIH Malang',
      space: space || 'Communal Area',
      targetParticipant:
        Number(getCell(row, headers, 'target participant').replace(/\D/g, '')) || 20,
      participantType:
        getCellByAliases(row, headers, PARTICIPANT_TYPE_HEADER_ALIASES) || undefined,
      startTime,
      endTime,
      organizer: getCell(row, headers, 'organizer') || 'Mitra GSIH Malang',
      picGsih: getCell(row, headers, 'pic gsih') || 'Frontdesk',
      renterName: getCell(row, headers, 'name pic partner') || 'PIC Partner',
      renterPhone: getCell(row, headers, 'phone pic partner') || '-',
      renterEmail: getCell(row, headers, 'email pic partner') || 'partner@garudaspark.id',
      documentUrl:
        getCellByAliases(row, headers, DOCUMENT_LINK_HEADER_ALIASES) || undefined,
    });
  }

  return {
    spreadsheetId,
    spreadsheetTitle: title,
    sheetName: actualSheetTitle,
    totalDataRows,
    skippedExternalCount,
    events,
  };
}

function colIndexToLetter(zeroBasedCol: number): string {
  let n = zeroBasedCol + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

function formatDayName(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ][dt.getDay()];
}

function formatDisplayDateForSheet(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${d}-${months[(m || 1) - 1]}-${y}`;
}

export async function pushBookingsToMalangSheet(
  accessToken: string,
  spreadsheetIdOrUrl: string | undefined,
  bookings: BookingRecord[],
): Promise<{ updatedCount: number; insertedCount: number; warning?: string }> {
  const spreadsheetId = extractSpreadsheetId(spreadsheetIdOrUrl);
  const { actualSheetTitle } = await verifyMalangSheetExists(
    accessToken,
    spreadsheetId,
  );
  const sheetPrefix = formatSheetRangePrefix(actualSheetTitle);

  const range = encodeURIComponent(`${sheetPrefix}!A1:AZ2500`);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${range}?valueRenderOption=FORMATTED_VALUE`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) {
    const msg = await extractGoogleApiErrorMessage(
      res,
      `Gagal membaca struktur sheet "${actualSheetTitle}" sebelum menulis data.`,
    );
    throw new Error(msg);
  }

  const data = (await res.json()) as { values?: unknown[][] };
  const rows = Array.isArray(data.values) ? data.values : [];
  if (rows.length === 0) {
    throw new Error(`Header baris 1 pada sheet "${actualSheetTitle}" belum tersedia.`);
  }

  const headerRowIdx = findHeaderRowIndex(rows);
  const headers = buildHeaderIndexMap(rows[headerRowIdx] || []);
  const eventColIdx = headers['event name'];
  const dateColIdx = headers['date start'];
  const bookingCodeColIdx = headers['booking code'] ?? headers['kode booking'];
  if (eventColIdx === undefined || dateColIdx === undefined) {
    throw new Error(`Kolom "Event Name" atau "Date Start" tidak ditemukan pada sheet "${actualSheetTitle}".`);
  }

  let lastDataRowNumber = headerRowIdx + 1;
  const existingKeyToRow = new Map<string, number>();
  const existingCodeToRow = new Map<string, number>();
  const existingRowToCode = new Map<number, string>();

  for (let i = headerRowIdx + 1; i < rows.length; i += 1) {
    const row = rows[i] || [];
    const evName = getCell(row, headers, 'event name').trim();
    const stDate = parseSheetDateToIso(getCell(row, headers, 'date start'));
    const bookingCode =
      getCell(row, headers, 'booking code') ||
      getCell(row, headers, 'kode booking');
    if (evName || stDate) {
      lastDataRowNumber = i + 1;
    }
    if (evName && stDate) {
      existingKeyToRow.set(`${evName.toLowerCase()}__${stDate}`, i + 1);
    }
    if (bookingCode.trim()) {
      const codeKey = bookingCode.trim().toUpperCase();
      existingCodeToRow.set(codeKey, i + 1);
      existingRowToCode.set(i + 1, codeKey);
    }
  }

  const valueUpdates: Array<{ range: string; values: unknown[][] }> = [];
  let updatedCount = 0;
  let insertedCount = 0;
  let nextAppendRow = lastDataRowNumber + 1;

  for (const b of bookings) {
    const key = `${b.eventName.trim().toLowerCase()}__${b.startDate}`;
    const bookingCode = b.bookingCode.trim().toUpperCase();
    const fallbackRow = existingKeyToRow.get(key);
    const existingRow =
      existingCodeToRow.get(bookingCode) ??
      (fallbackRow &&
      (!existingRowToCode.has(fallbackRow) ||
        existingRowToCode.get(fallbackRow) === bookingCode)
        ? fallbackRow
        : undefined);
    const targetRow = existingRow ?? nextAppendRow;
    if (!existingRow) {
      nextAppendRow += 1;
      insertedCount += 1;
    } else {
      updatedCount += 1;
    }
    existingKeyToRow.set(key, targetRow);
    existingCodeToRow.set(bookingCode, targetRow);
    existingRowToCode.set(targetRow, bookingCode);

    const isInternalGsih = /gsih|garuda\s*spark/i.test(b.organizationName);
    const spaceVal =
      b.room === 'Komunal Area'
        ? 'Communal Area'
        : b.room === 'Meeting Room'
          ? 'Meeting Room'
          : 'All Area';

    const statusVal = b.status || 'Need Approval';

    const shortDescription = toSingleParagraphText(b.eventDescription);
    const participantTypeVal = b.participantType || 'Open for Public';
    const documentUrlVal = String(b.documentUrl || '').trim();

    const fieldPairs: Array<[string | string[], unknown, boolean]> = [
      ['date start', formatDisplayDateForSheet(b.startDate), false],
      ['date end', formatDisplayDateForSheet(b.endDate), false],
      ['event name', b.eventName, false],
      ['add to calendar', Boolean(b.googleCalendarEventId), false],
      ['status', statusVal, false],
      ['type of event', b.eventType, false],
      ['owning', isInternalGsih ? 'Own' : 'Collab', false],
      ['place', 'GSIH Malang', false],
      ['space', spaceVal, false],
      ['day', formatDayName(b.startDate), false],
      ['target participant', b.participantCount, false],
      ['time start (wib)', `${b.startTime}:00`, false],
      ['time end (wib)', `${b.endTime}:00`, false],
      ['organizer', b.organizationName, false],
      ['book form', 'Done', false],
      ['pic gsih', b.picGsih, false],
      ['name pic partner', b.renterName, false],
      ['phone pic partner', b.renterPhone, false],
      ['email pic partner', b.renterEmail, false],
      ['support gsih', 'Venue', true],
      ...(shortDescription
        ? [[DESCRIPTION_HEADER_ALIASES, shortDescription, false] as [string[], unknown, boolean]]
        : []),
      [PARTICIPANT_TYPE_HEADER_ALIASES, participantTypeVal, false],
      ...(documentUrlVal
        ? [[DOCUMENT_LINK_HEADER_ALIASES, documentUrlVal, false] as [string[], unknown, boolean]]
        : []),
    ];

    for (const [headerKeys, val, onlyOnInsert] of fieldPairs) {
      if (existingRow && onlyOnInsert) continue;
      const colIdx = Array.isArray(headerKeys)
        ? findHeaderColByAliases(headers, headerKeys)
        : headers[headerKeys];
      if (colIdx === undefined) continue;
      const letter = colIndexToLetter(colIdx);
      valueUpdates.push({
        range: `${sheetPrefix}!${letter}${targetRow}`,
        values: [[val]],
      });
    }

    if (bookingCodeColIdx !== undefined) {
      const letter = colIndexToLetter(bookingCodeColIdx);
      valueUpdates.push({
        range: `${sheetPrefix}!${letter}${targetRow}`,
        values: [[b.bookingCode]],
      });
    }
  }

  const warning =
    bookingCodeColIdx === undefined
      ? 'Kolom Booking Code/Kode Booking belum ada. Tambahkan kolom tersebut di sheet agar kode ikut tersinkron.'
      : undefined;

  if (valueUpdates.length === 0) {
    return { updatedCount: 0, insertedCount: 0, warning };
  }

  const batchRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: valueUpdates,
      }),
    },
  );

  if (batchRes.status === 401) {
    clearCachedGoogleToken();
    throw new Error('Sesi Google Sheets berakhir. Silakan Sign in with Google ulang.');
  }
  if (batchRes.status === 403) {
    const errMsg = await extractGoogleApiErrorMessage(
      batchRes,
      `Akun Google yang login tidak memiliki izin Editor untuk menulis ke tab ${TARGET_SHEET_NAME}.`,
    );
    throw new Error(
      `Gagal menulis ke tab ${TARGET_SHEET_NAME}: pastikan akun Google Anda sudah diberi akses Editor pada file Spreadsheet dan proteksi sheet ${TARGET_SHEET_NAME}. (${errMsg})`,
    );
  }
  if (!batchRes.ok) {
    const errText = await batchRes.text().catch(() => '');
    throw new Error(errText || `Gagal menyimpan pembaruan ke Google Sheet ${TARGET_SHEET_NAME}.`);
  }

  return { updatedCount, insertedCount, warning };
}
