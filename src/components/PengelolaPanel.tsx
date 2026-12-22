import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  DownloadCloud,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Lock,
  LogOut,
  MessageCircle,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react';
import {
  BOOKING_STATUS_OPTIONS,
  type AdminHubSettings,
  type BookingRecord,
  type BookingStatus,
  type EventType,
  type LayoutType,
  type ParticipantType,
  type PicName,
  type RoomType,
} from '../types/booking.ts';
import {
  buildAutoResponseMessage,
  findConflictingBookings,
  formatIndonesianDate,
  formatShortDate,
  formatSubmittedTimestamp,
  getDayOperationalInfo,
  getMaxBookingCapacity,
  HOURLY_TIMELINE_SLOTS,
  normalizePhoneForWhatsApp,
  type HolidayCalendar,
  timeToMinutes,
  toDateKey,
} from '../utils/calendar.ts';
import { evaluatePasscodeStrength } from '../utils/passcode.ts';
import {
  buildGoogleCalendarTemplateUrl,
  getGoogleCalendarToken,
  initGoogleCalendarAuth,
  signInGoogleCalendar,
  signOutGoogleCalendar,
} from '../services/googleCalendar.ts';
import {
  AUTHORIZED_MALANG_SHEET_EMAILS,
  DEFAULT_MALANG_SPREADSHEET_ID,
  pushBookingsToMalangSheet,
  readMalangSheetEvents,
} from '../services/googleSheets.ts';

interface PengelolaPanelProps {
  isOpen: boolean;
  holidays: HolidayCalendar;
  operationalHolidayOverrides: readonly string[];
  refreshTrigger?: number;
  onClose: () => void;
  onBookingsChanged: () => void;
  onSettingsChanged: () => void;
  onJumpToCalendarDate?: (dateStr: string) => void;
}

const DEFAULT_APPROVED_AUTO_RESPONSE =
  'Halo {nama_penyewa}, pengajuan peminjaman {ruangan} di Garuda Spark Malang untuk kegiatan "{nama_acara}" ({kode_booking}) pada {tanggal} pukul {jam} telah kami terima dan setujui. Selanjutnya silahkan Anda & Tim membaca SOP pada link berikut: s.id/panduanpengguna untuk kenyamanan bersama. Terima kasih, sampai bertemu di Garuda Spark Malang!';

const DEFAULT_REJECTED_AUTO_RESPONSE =
  'Halo {nama_penyewa}, terima kasih telah mengajukan peminjaman {ruangan} di Garuda Spark Malang untuk kegiatan "{nama_acara}" ({kode_booking}) pada {tanggal} pukul {jam}. Mohon maaf, pengajuan Anda belum dapat kami akomodasi karena ada ketentuan kegiatan yang belum selaras dengan aturan/fokus penggunaan ruang di Garuda Spark Malang. Silakan balas pesan ini bila ingin mengetahui ketentuannya atau mendiskusikan penyesuaian agar kegiatan tetap bisa berjalan. Terima kasih atas pengertiannya';

const DEFAULT_RESCHEDULE_AUTO_RESPONSE =
  'Halo {nama_penyewa}, terkait pengajuan peminjaman {ruangan} di Garuda Spark Malang untuk kegiatan "{nama_acara}" ({kode_booking}), slot waktu sebelumnya sudah terisi oleh kegiatan lain sehingga jadwal pelaksanaan kami geser ke {tanggal} pukul {jam}. Mohon konfirmasinya apakah jadwal pengganti tersebut sesuai untuk Anda & Tim. Apabila belum sesuai, silakan lihat jadwal lain yang masih tersedia pada kalender booking kami atau hubungi tim kami kembali. Terima kasih!';

const APPS_SCRIPT_SNIPPET = `/**
 * Webhook Google Apps Script (Satu Arah: Website -> Sheet Malang)
 * TERKUNCI KHUSUS: Hanya menerima data dari website dan menulis/memperbarui ke sheet Malang.
 * Tidak akan menyentuh sheet/tab lain (Malang_Testing, Jakarta, BSD, Bandung, dll).
 */
var TARGET_SHEET_NAME = 'Malang';
var FALLBACK_SPREADSHEET_ID = '1Tmr0MDqDu0h7kZo0QRBi2yxLmfUawXQpOr4rIPPhoCo';

function cleanSheetParam_(val) {
  return String(val || '').replace(/^["']+|["']+$/g, '').trim();
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ ok: false, error: 'Payload kosong.' });
    }

    var payload = JSON.parse(e.postData.contents);
    var reqTarget = cleanSheetParam_(payload.targetSheet);
    if (reqTarget && reqTarget.toLowerCase() !== TARGET_SHEET_NAME.toLowerCase()) {
      return jsonResponse_({
        ok: false,
        error: 'Akses ditolak: webhook ini hanya menulis ke sheet ' + TARGET_SHEET_NAME + '.'
      });
    }

    var sheet = getMalangSheet_();
    if (!sheet) {
      return jsonResponse_({
        ok: false,
        error: 'Sheet ' + TARGET_SHEET_NAME + ' tidak ditemukan di spreadsheet ini.'
      });
    }

    var headerInfo = getHeaderInfo_(sheet);
    var headerMap = headerInfo.map;
    var headerRow = headerInfo.headerRow;
    if (Object.keys(headerMap).length === 0) {
      headerInfo = initializeMalangHeaders_(sheet);
      headerMap = headerInfo.map;
      headerRow = headerInfo.headerRow;
    }

    if (payload.action === 'batch_upsert' && Array.isArray(payload.bookings)) {
      var list = payload.bookings.slice().reverse();
      var count = 0;
      for (var i = 0; i < list.length; i++) {
        upsertBookingRow_(sheet, headerMap, headerRow, list[i]);
        count++;
      }
      return jsonResponse_({
        ok: true,
        sheet: sheet.getName(),
        action: 'batch_upsert',
        syncedCount: count
      });
    }

    if (payload.action === 'delete') {
      var deletedRow = deleteBookingRow_(sheet, headerMap, headerRow, payload);
      return jsonResponse_({
        ok: true,
        sheet: sheet.getName(),
        action: 'delete',
        deletedRow: deletedRow
      });
    }

    var rowNum = upsertBookingRow_(sheet, headerMap, headerRow, payload);
    return jsonResponse_({
      ok: true,
      sheet: sheet.getName(),
      action: 'upsert',
      row: rowNum
    });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function getMalangSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.openById(FALLBACK_SPREADSHEET_ID);
  if (!ss) return null;
  var exact = ss.getSheetByName(TARGET_SHEET_NAME);
  if (exact) return exact;
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (String(sheets[i].getName() || '').trim().toLowerCase() === TARGET_SHEET_NAME.toLowerCase()) {
      return sheets[i];
    }
  }
  return null;
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function normalizeHeader_(val) {
  return String(val || '').trim().toLowerCase().replace(/\\s+/g, ' ');
}

function getHeaderInfo_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), 24);
  if (lastRow === 0) return { map: {}, headerRow: 1 };
  var scanRows = Math.min(lastRow, 5);
  var grid = sheet.getRange(1, 1, scanRows, lastCol).getValues();
  for (var r = 0; r < grid.length; r++) {
    var rowMap = {};
    for (var c = 0; c < grid[r].length; c++) {
      var key = normalizeHeader_(grid[r][c]);
      if (key) rowMap[key] = c + 1;
    }
    if (rowMap['event name'] && rowMap['date start']) {
      return { map: rowMap, headerRow: r + 1 };
    }
  }
  var fallbackMap = {};
  for (var c2 = 0; c2 < grid[0].length; c2++) {
    var k2 = normalizeHeader_(grid[0][c2]);
    if (k2) fallbackMap[k2] = c2 + 1;
  }
  return { map: fallbackMap, headerRow: 1 };
}

function initializeMalangHeaders_(sheet) {
  var headers = [
    'Date Start', 'Date End', 'Event Name', 'Add to Calendar', 'Add to Platform',
    'Status', 'Type of Event', 'Owning', 'Place', 'Space', 'Day',
    'Target Participant', 'Total Attended', 'Time Start (WIB)', 'Time End (WIB)',
    'Organizer', 'Book Form', 'Report Form', 'PIC GSIH', 'Name PIC Partner',
    'Phone PIC Partner', 'Email PIC Partner', 'Support GSIH',
    'Short Description (1 paragraph)', 'Jenis Peserta', 'Document/ToR Link'
  ];
  sheet.getRange(1, 2, 1, headers.length).setValues([headers]);
  return getHeaderInfo_(sheet);
}

function findLastDataRow_(sheet, headerMap, headerRow) {
  var hRow = headerRow || 1;
  var maxRow = sheet.getLastRow();
  if (maxRow <= hRow) return hRow;
  var eventCol = headerMap['event name'] || 4;
  var dateCol = headerMap['date start'] || 2;
  var eventVals = sheet.getRange(1, eventCol, maxRow, 1).getValues();
  var dateVals = sheet.getRange(1, dateCol, maxRow, 1).getValues();
  for (var r = maxRow - 1; r >= hRow; r--) {
    if (String(eventVals[r][0] || '').trim() !== '' || String(dateVals[r][0] || '').trim() !== '') {
      return r + 1;
    }
  }
  return hRow;
}

function findExistingRow_(sheet, headerMap, headerRow, data) {
  var hRow = headerRow || 1;
  var lastRow = findLastDataRow_(sheet, headerMap, hRow);
  if (lastRow <= hRow || !headerMap['event name']) return -1;

  var eventCol = headerMap['event name'];
  var dateCol = headerMap['date start'];
  var codeCol = headerMap['booking code'] || headerMap['kode booking'];
  var bookingCode = String(data.bookingCode || '').trim();
  var targetName = String(data.eventName || '').trim().toLowerCase();
  var targetDate = String(data.startDate || '').trim();
  var prevName = String(data.previousEventName || '').trim().toLowerCase();
  var prevDate = String(data.previousStartDate || '').trim();

  var numRows = lastRow - hRow;
  var notes = sheet.getRange(hRow + 1, eventCol, numRows, 1).getNotes();
  var eventVals = sheet.getRange(hRow + 1, eventCol, numRows, 1).getValues();
  var dateVals = dateCol ? sheet.getRange(hRow + 1, dateCol, numRows, 1).getValues() : null;
  var codeVals = codeCol ? sheet.getRange(hRow + 1, codeCol, numRows, 1).getValues() : null;

  if (bookingCode) {
    for (var i = 0; i < notes.length; i++) {
      if (String(notes[i][0] || '').indexOf('[GSIH-CODE:' + bookingCode + ']') !== -1) {
        return hRow + 1 + i;
      }
      if (codeVals && String(codeVals[i][0] || '').trim() === bookingCode) {
        return hRow + 1 + i;
      }
    }
  }

  for (var j = 0; j < eventVals.length; j++) {
    var rowName = String(eventVals[j][0] || '').trim().toLowerCase();
    var rowDate = dateVals ? formatIsoDate_(dateVals[j][0]) : '';
    if (targetName && rowName === targetName && (!targetDate || rowDate === targetDate)) {
      return hRow + 1 + j;
    }
    if (prevName && rowName === prevName && (!prevDate || rowDate === prevDate)) {
      return hRow + 1 + j;
    }
  }
  return -1;
}

function upsertBookingRow_(sheet, headerMap, headerRow, data) {
  var existingRow = findExistingRow_(sheet, headerMap, headerRow, data);
  var isUpdate = existingRow !== -1;
  var row = isUpdate ? existingRow : findLastDataRow_(sheet, headerMap, headerRow) + 1;

  if (row > sheet.getMaxRows()) {
    sheet.insertRowAfter(sheet.getMaxRows());
  }

  var startDateObj = parseIsoDate_(data.startDate);
  var endDateObj = parseIsoDate_(data.endDate || data.startDate);
  var startTimeObj = parseTimeObj_(data.startTime);
  var endTimeObj = parseTimeObj_(data.endTime);

  writeCellSafe_(sheet, row, headerMap['date start'], startDateObj, null, false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['date end'], endDateObj, null, false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['event name'], data.eventName || '', null, false, false, isUpdate);

  if (headerMap['event name'] && data.bookingCode) {
    var eventCell = sheet.getRange(row, headerMap['event name']);
    var tag = '[GSIH-CODE:' + data.bookingCode + ']';
    var currentNote = String(eventCell.getNote() || '');
    if (currentNote.indexOf(tag) === -1) {
      eventCell.setNote(tag);
    }
  }

  writeCellSafe_(sheet, row, headerMap['add to calendar'], Boolean(data.addToCalendar), null, false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['add to platform'], false, null, false, true, isUpdate);
  writeCellSafe_(sheet, row, headerMap['status'], data.status, getStatusCandidates_(data.status), false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['type of event'], data.eventType, [data.eventType || 'Workshop', 'Workshop', 'Meetup'], false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['owning'], data.owning || 'Collab', [data.owning || 'Collab', 'Collab', 'Own'], false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['place'], data.place || 'GSIH Malang', [data.place || 'GSIH Malang', 'GSIH Malang'], false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['space'], data.space || 'Communal Area', getSpaceCandidates_(data.room, data.space), false, false, isUpdate);

  if (startDateObj && headerMap['day']) {
    var dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    writeCellSafe_(sheet, row, headerMap['day'], dayNames[startDateObj.getDay()], null, false, false, isUpdate);
  }

  writeCellSafe_(sheet, row, headerMap['target participant'], Number(data.participantCount) || '', null, false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['time start (wib)'], startTimeObj || data.startTime || '', null, false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['time end (wib)'], endTimeObj || data.endTime || '', null, false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['organizer'], data.organizationName || '', null, false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['book form'], 'Done', ['Done'], false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['pic gsih'], data.picGsih || '', [data.picGsih || 'Frontdesk', 'Frontdesk'], false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['name pic partner'], data.renterName || '', null, false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['phone pic partner'], String(data.renterPhone || ''), null, true, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['email pic partner'], data.renterEmail || '', null, false, false, isUpdate);
  writeCellSafe_(sheet, row, headerMap['support gsih'], 'Venue', ['Venue'], false, true, isUpdate);

  var shortDesc = String(data.shortDescription || data.eventDescription || '')
    .replace(/[\\r\\n\\t]+/g, ' ')
    .replace(/\\s{2,}/g, ' ')
    .trim();
  var descCol = getHeaderCol_(headerMap, [
    'short description (1 paragraph)',
    'short description',
    'deskripsi event',
    'event description',
    'description'
  ]);
  if (descCol && shortDesc) {
    writeCellSafe_(sheet, row, descCol, shortDesc, null, false, false, isUpdate);
  }

  var participantTypeVal = String(data.participantType || 'Open for Public').trim();
  var participantTypeCol = getHeaderCol_(headerMap, [
    'jenis peserta',
    'participant type',
    'target audience'
  ]);
  if (participantTypeCol && participantTypeVal) {
    writeCellSafe_(
      sheet,
      row,
      participantTypeCol,
      participantTypeVal,
      [participantTypeVal, 'Open for Public', 'Internal Only', 'Invitation Only'],
      false,
      false,
      isUpdate
    );
  }

  var documentUrlVal = String(data.documentUrl || '').trim();
  var documentUrlCol = getHeaderCol_(headerMap, [
    'document/tor link',
    'document / tor link',
    'document/tor',
    'tor link',
    'document link',
    'link proposal/tor',
    'dokumen kegiatan (link proposal/tor)',
    'dokumen kegiatan'
  ]);
  if (documentUrlCol && documentUrlVal) {
    writeCellSafe_(sheet, row, documentUrlCol, documentUrlVal, null, false, false, isUpdate);
  }

  var codeCol = headerMap['booking code'] || headerMap['kode booking'];
  if (codeCol && data.bookingCode) {
    writeCellSafe_(sheet, row, codeCol, data.bookingCode, null, false, false, isUpdate);
  }

  return row;
}

function deleteBookingRow_(sheet, headerMap, headerRow, data) {
  var row = findExistingRow_(sheet, headerMap, headerRow, data);
  if (row > (headerRow || 1)) {
    sheet.deleteRow(row);
    return row;
  }
  return -1;
}

function writeCellSafe_(sheet, row, col, value, candidates, isPhoneText, preserveIfFilled, isUpdate) {
  if (!col) return;
  var cell = sheet.getRange(row, col);
  if (cell.getFormula()) return;
  if (isUpdate && preserveIfFilled && String(cell.getValue() || '').trim() !== '') return;

  var finalVal = value;
  if (candidates && candidates.length) {
    finalVal = resolveValidatedValue_(cell, candidates);
    if (finalVal === null) return;
  }

  if (isPhoneText) {
    cell.setNumberFormat('@');
  }
  try {
    cell.setValue(finalVal);
  } catch (err) {
    // Abaikan jika validasi kolom menolak nilai tertentu agar kolom lain tetap tersinkron
  }
}

function resolveValidatedValue_(cell, candidates) {
  var rule = cell.getDataValidation();
  if (!rule || rule.getAllowInvalid()) {
    return candidates[0];
  }
  var criteria = rule.getCriteriaType();
  var allowed = [];
  if (criteria === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) {
    allowed = rule.getCriteriaValues()[0] || [];
  } else if (criteria === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE) {
    var rangeVals = rule.getCriteriaValues()[0].getValues();
    for (var r = 0; r < rangeVals.length; r++) {
      for (var c = 0; c < rangeVals[r].length; c++) {
        if (String(rangeVals[r][c] || '').trim()) allowed.push(String(rangeVals[r][c]));
      }
    }
  } else {
    return candidates[0];
  }

  for (var i = 0; i < candidates.length; i++) {
    var cand = String(candidates[i] || '').trim().toLowerCase();
    for (var j = 0; j < allowed.length; j++) {
      if (String(allowed[j]).trim().toLowerCase() === cand) {
        return allowed[j];
      }
    }
  }
  return null;
}

function getStatusCandidates_(status) {
  var s = String(status || '').trim();
  if (s === 'Approved') {
    return ['Approved', 'Confirmed', 'Scheduled', 'Booked'];
  }
  if (s === 'Upcoming') {
    return ['Upcoming', 'Scheduled', 'Confirmed', 'Approved', 'Planned'];
  }
  if (s === 'Done') {
    return ['Done', 'Completed', 'Finished', 'Approved'];
  }
  if (s === 'Rejected') {
    return ['Rejected', 'Cancelled', 'Canceled', 'Declined'];
  }
  if (s === 'Canceled') {
    return ['Canceled', 'Cancelled', 'Rejected', 'Cancel'];
  }
  return ['Need Approval', 'Pending', 'Waiting', 'Requested', 'Planned', 'Not Started'];
}

function getSpaceCandidates_(room, space) {
  if (room === 'Meeting Room' || space === 'Meeting Room') {
    return ['Meeting Room'];
  }
  if (room === 'All Area' || space === 'All Area') {
    return ['All Area', 'Communal Area + Meeting Room', 'Communal Area & Meeting Room', 'Communal Area'];
  }
  return ['Communal Area', 'Komunal Area'];
}

function getHeaderCol_(headerMap, aliases) {
  for (var i = 0; i < aliases.length; i++) {
    var col = headerMap[aliases[i]];
    if (col) return col;
  }
  return null;
}

function parseIsoDate_(str) {
  var m = String(str || '').trim().match(/^(\\d{4})-(\\d{2})-(\\d{2})$/);
  if (!m) return '';
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function parseTimeObj_(str) {
  var m = String(str || '').trim().match(/^(\\d{1,2}):(\\d{2})$/);
  if (!m) return null;
  return new Date(1899, 11, 30, Number(m[1]), Number(m[2]), 0);
}

function formatIsoDate_(val) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
  }
  var s = String(val).trim();
  if (/^\\d{4}-\\d{2}-\\d{2}$/.test(s)) return s;
  var monthMap = {
    jan: '01', january: '01', januari: '01',
    feb: '02', february: '02', februari: '02',
    mar: '03', march: '03', maret: '03',
    apr: '04', april: '04',
    may: '05', mei: '05',
    jun: '06', june: '06', juni: '06',
    jul: '07', july: '07', juli: '07',
    aug: '08', august: '08', agustus: '08', agt: '08',
    sep: '09', sept: '09', september: '09',
    oct: '10', october: '10', okt: '10', oktober: '10',
    nov: '11', november: '11',
    dec: '12', december: '12', des: '12', desember: '12'
  };
  var dmy = s.match(/^(\\d{1,2})[\\s\\-/]+([a-zA-Z]+)[\\s\\-/,]+(\\d{4})$/);
  if (dmy && monthMap[dmy[2].toLowerCase()]) {
    return dmy[3] + '-' + monthMap[dmy[2].toLowerCase()] + '-' + ('0' + dmy[1]).slice(-2);
  }
  var slash = s.match(/^(\\d{1,2})[\\/\\-](\\d{1,2})[\\/\\-](\\d{4})$/);
  if (slash) {
    var p1 = Number(slash[1]);
    var p2 = Number(slash[2]);
    var d = p2 > 12 && p1 <= 12 ? p2 : p1;
    var m = p2 > 12 && p1 <= 12 ? p1 : p2;
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
      return slash[3] + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
    }
  }
  return '';
}`;

export function PengelolaPanel({
  isOpen,
  holidays,
  operationalHolidayOverrides,
  refreshTrigger = 0,
  onClose,
  onBookingsChanged,
  onSettingsChanged,
}: PengelolaPanelProps) {
  const [token, setToken] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [usingEnvPasscode, setUsingEnvPasscode] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [confirmPasscodeInput, setConfirmPasscodeInput] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [weakPasscodeWarning, setWeakPasscodeWarning] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [currentPassInput, setCurrentPassInput] = useState('');
  const [newPassInput, setNewPassInput] = useState('');
  const [confirmNewPassInput, setConfirmNewPassInput] = useState('');
  const [changingPasscode, setChangingPasscode] = useState(false);
  const [passcodeChangeError, setPasscodeChangeError] = useState('');
  const [passcodeChangeNotice, setPasscodeChangeNotice] = useState('');

  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'Semua' | BookingStatus>('Semua');
  const [bookingSort, setBookingSort] = useState<'newest' | 'oldest' | 'name-asc' | 'name-desc'>('newest');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDetail, setSelectedDetail] = useState<BookingRecord | null>(null);

  const [activeTab, setActiveTab] = useState<'spreadsheet' | 'integrasi'>('spreadsheet');
  const [settings, setSettings] = useState<AdminHubSettings>({
    whatsappNumber: '6285113791454',
    googleFormUrl: '',
    googleSheetWebhookUrl: '',
    googleSpreadsheetId: DEFAULT_MALANG_SPREADSHEET_ID,
    operationalHolidayOverrides: [],
    autoResponseTemplate: DEFAULT_APPROVED_AUTO_RESPONSE,
    autoResponseRejectedTemplate: DEFAULT_REJECTED_AUTO_RESPONSE,
    autoResponseRescheduleTemplate: DEFAULT_RESCHEDULE_AUTO_RESPONSE,
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [actionError, setActionError] = useState('');

  const [specialModalOpen, setSpecialModalOpen] = useState(false);
  const [savingSpecial, setSavingSpecial] = useState(false);
  const [specialError, setSpecialError] = useState('');
  const [specialForm, setSpecialForm] = useState({
    organizationName: '',
    eventName: '',
    eventType: 'Workshop' as EventType,
    eventDescription: '',
    startDate: toDateKey(new Date()),
    endDate: toDateKey(new Date()),
    startTime: '09:00',
    endTime: '17:00',
    participantCount: '30',
    picGsih: 'Irfan' as PicName,
    room: 'Komunal Area' as RoomType,
    layout: 'Classroom (meja & kursi)' as LayoutType,
    participantType: 'Open for Public' as ParticipantType,
    renterName: '',
    renterPhone: '',
    renterEmail: '',
    documentUrl: '',
  });

  const [editingBooking, setEditingBooking] = useState<BookingRecord | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');
  const [editForm, setEditForm] = useState({
    startDate: '',
    endDate: '',
    startTime: '09:00',
    endTime: '12:00',
    room: 'Komunal Area' as RoomType,
    layout: 'Classroom (meja & kursi)' as LayoutType,
    picGsih: 'Frontdesk' as PicName,
    status: 'Need Approval' as BookingStatus,
    adminNote: '',
  });

  const [gcalConnected, setGcalConnected] = useState(false);
  const [gcalUserEmail, setGcalUserEmail] = useState<string | null>(null);
  const [gcalAuthLoading, setGcalAuthLoading] = useState(false);
  const [sheetSyncLoading, setSheetSyncLoading] = useState(false);
  const [sheetSyncNotice, setSheetSyncNotice] = useState('');
  const [directSheetSyncing, setDirectSheetSyncing] = useState(false);
  const [sheetPullLoading, setSheetPullLoading] = useState(false);
  const [sheetWriteConfirmOpen, setSheetWriteConfirmOpen] = useState(false);

  const sheetPullBusyRef = useRef(false);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const topScrollRef = useRef<HTMLDivElement | null>(null);
  const topSpacerRef = useRef<HTMLDivElement | null>(null);
  const isSyncingScrollRef = useRef(false);
  const holdDelayRef = useRef<number | null>(null);
  const holdRafRef = useRef<number | null>(null);
  const didHoldScrollRef = useRef(false);
  const dragPanRef = useRef<{
    active: boolean;
    startX: number;
    scrollLeft: number;
    moved: boolean;
  }>({ active: false, startX: 0, scrollLeft: 0, moved: false });
  const [isDraggingTable, setIsDraggingTable] = useState(false);
  const [tableScrollState, setTableScrollState] = useState({
    canScrollLeft: false,
    canScrollRight: false,
    hasOverflow: false,
  });

  const updateTableScrollState = useCallback(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const scrollWidth = el.scrollWidth;
    const clientWidth = el.clientWidth;
    const scrollLeft = el.scrollLeft;
    if (topSpacerRef.current) {
      topSpacerRef.current.style.width = `${scrollWidth}px`;
    }
    const hasOverflow = scrollWidth > clientWidth + 2;
    const canScrollLeft = scrollLeft > 2;
    const canScrollRight = scrollLeft + clientWidth < scrollWidth - 2;
    setTableScrollState((prev) => {
      if (
        prev.hasOverflow === hasOverflow &&
        prev.canScrollLeft === canScrollLeft &&
        prev.canScrollRight === canScrollRight
      ) {
        return prev;
      }
      return { hasOverflow, canScrollLeft, canScrollRight };
    });
  }, []);

  useEffect(() => {
    fetch('/api/admin/status')
      .then((r) => r.json())
      .then((d: { configured?: boolean; usingEnvPasscode?: boolean }) => {
        setConfigured(Boolean(d.configured));
        setUsingEnvPasscode(Boolean(d.usingEnvPasscode));
      })
      .catch(() => setConfigured(true));
  }, []);

  useEffect(() => {
    const unsubscribe = initGoogleCalendarAuth(
      (user) => {
        setGcalConnected(true);
        setGcalUserEmail(user.email || user.displayName || 'Akun Google');
      },
      () => {
        setGcalConnected(false);
        setGcalUserEmail(null);
      },
    );
    return () => unsubscribe();
  }, []);

  const loadAdminData = useCallback(async (bearer: string) => {
    setLoadingData(true);
    setActionError('');
    try {
      const [bookRes, setRes] = await Promise.all([
        fetch('/api/admin/bookings', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${bearer}` },
        }),
        fetch('/api/admin/settings', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${bearer}` },
        }),
      ]);
      if (bookRes.status === 401 || setRes.status === 401) {
        setToken(null);
        return;
      }
      const bookData = (await bookRes.json()) as { bookings?: BookingRecord[] };
      const setData = (await setRes.json()) as { settings?: AdminHubSettings };
      if (bookData.bookings) setBookings(bookData.bookings);
      if (setData.settings) {
        setSettings(setData.settings);
        setSettingsDirty(false);
      }
    } catch {
      setActionError('Gagal memuat data pengelola.');
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen && token) {
      void loadAdminData(token);
    }
  }, [isOpen, token, refreshTrigger, loadAdminData]);

  // Google Sheets tidak menyediakan webhook masuk (sheet -> app), jadi perubahan
  // di sheet ditarik lewat polling saat panel pengelola terbuka dan sesi Google aktif.
  useEffect(() => {
    if (!isOpen || !token || !gcalConnected) return;
    const intervalId = window.setInterval(() => {
      if (!sheetPullBusyRef.current) void handlePullFromMalangSheet();
    }, 60000);
    return () => window.clearInterval(intervalId);
  }, [isOpen, token, gcalConnected]);

  useEffect(() => {
    if (!isOpen || !token || activeTab !== 'spreadsheet') return;
    const el = tableScrollRef.current;
    if (!el) return;
    updateTableScrollState();
    const rafId = window.requestAnimationFrame(updateTableScrollState);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        updateTableScrollState();
      });
      observer.observe(el);
      if (el.firstElementChild) {
        observer.observe(el.firstElementChild);
      }
    }
    window.addEventListener('resize', updateTableScrollState);
    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', updateTableScrollState);
    };
  }, [isOpen, token, activeTab, bookings.length, loadingData, statusFilter, searchQuery, tableScrollState.hasOverflow, updateTableScrollState]);

  useEffect(() => {
    if (!tableScrollState.hasOverflow) return;
    const el = tableScrollRef.current;
    const topEl = topScrollRef.current;
    const spacer = topSpacerRef.current;
    if (!el || !topEl || !spacer) return;
    spacer.style.width = `${el.scrollWidth}px`;
    topEl.scrollLeft = el.scrollLeft;
  }, [tableScrollState.hasOverflow, bookings.length, statusFilter, searchQuery]);

  const stopHoldScroll = useCallback(() => {
    if (holdDelayRef.current !== null) {
      window.clearTimeout(holdDelayRef.current);
      holdDelayRef.current = null;
    }
    if (holdRafRef.current !== null) {
      window.cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
  }, []);

  const stopTableDrag = useCallback(() => {
    dragPanRef.current.active = false;
    setIsDraggingTable(false);
  }, []);

  useEffect(() => {
    const handleGlobalUp = () => {
      stopHoldScroll();
      stopTableDrag();
    };
    window.addEventListener('pointerup', handleGlobalUp);
    window.addEventListener('pointercancel', handleGlobalUp);
    window.addEventListener('blur', handleGlobalUp);
    return () => {
      stopHoldScroll();
      window.removeEventListener('pointerup', handleGlobalUp);
      window.removeEventListener('pointercancel', handleGlobalUp);
      window.removeEventListener('blur', handleGlobalUp);
    };
  }, [stopHoldScroll, stopTableDrag]);

  function handleMainTableScroll() {
    const el = tableScrollRef.current;
    if (!el) return;
    if (!isSyncingScrollRef.current && topScrollRef.current) {
      isSyncingScrollRef.current = true;
      topScrollRef.current.scrollLeft = el.scrollLeft;
      window.requestAnimationFrame(() => {
        isSyncingScrollRef.current = false;
      });
    }
    updateTableScrollState();
  }

  function handleTopBarScroll() {
    const topEl = topScrollRef.current;
    const el = tableScrollRef.current;
    if (!topEl || !el) return;
    if (!isSyncingScrollRef.current) {
      isSyncingScrollRef.current = true;
      el.scrollLeft = topEl.scrollLeft;
      window.requestAnimationFrame(() => {
        isSyncingScrollRef.current = false;
      });
    }
    updateTableScrollState();
  }

  function handleScrollArrowClick(direction: -1 | 1) {
    if (didHoldScrollRef.current) {
      didHoldScrollRef.current = false;
      return;
    }
    const el = tableScrollRef.current;
    if (!el) return;
    const step = Math.max(280, Math.round(el.clientWidth * 0.48));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  }

  function startHoldScroll(direction: -1 | 1, e: React.PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return;
    stopHoldScroll();
    didHoldScrollRef.current = false;
    holdDelayRef.current = window.setTimeout(() => {
      didHoldScrollRef.current = true;
      const tick = () => {
        const el = tableScrollRef.current;
        if (!el) return;
        el.scrollLeft += direction * 12;
        updateTableScrollState();
        holdRafRef.current = window.requestAnimationFrame(tick);
      };
      holdRafRef.current = window.requestAnimationFrame(tick);
    }, 180);
  }

  function handleTableMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    if (e.button !== 0 || !tableScrollState.hasOverflow) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, select, input, textarea, label')) {
      return;
    }
    const el = tableScrollRef.current;
    if (!el) return;
    dragPanRef.current = {
      active: true,
      startX: e.clientX,
      scrollLeft: el.scrollLeft,
      moved: false,
    };
  }

  function handleTableMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    const state = dragPanRef.current;
    if (!state.active) return;
    const deltaX = e.clientX - state.startX;
    if (!state.moved && Math.abs(deltaX) > 4) {
      state.moved = true;
      setIsDraggingTable(true);
    }
    if (state.moved && tableScrollRef.current) {
      e.preventDefault();
      tableScrollRef.current.scrollLeft = state.scrollLeft - deltaX;
    }
  }

  function handleTableWheel(e: React.WheelEvent<HTMLDivElement>) {
    const el = tableScrollRef.current;
    if (!el || !tableScrollState.hasOverflow) return;
    if (e.shiftKey && Math.abs(e.deltaY) > 0) {
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    }
  }

  function handleTopBarWheel(e: React.WheelEvent<HTMLDivElement>) {
    const el = tableScrollRef.current;
    if (!el || !tableScrollState.hasOverflow) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta !== 0) {
      e.preventDefault();
      el.scrollLeft += delta;
    }
  }

  const setupStrength = useMemo(
    () => evaluatePasscodeStrength(passcodeInput),
    [passcodeInput],
  );
  const changePassStrength = useMemo(
    () => evaluatePasscodeStrength(newPassInput),
    [newPassInput],
  );

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');

    if (configured === false) {
      if (!setupStrength.isValid) {
        setAuthError(
          setupStrength.error ||
            'Passcode harus memenuhi seluruh kriteria keamanan.',
        );
        return;
      }
      if (passcodeInput !== confirmPasscodeInput) {
        setAuthError('Konfirmasi passcode tidak cocok.');
        return;
      }
    }

    setAuthLoading(true);
    const endpoint = configured ? '/api/admin/login' : '/api/admin/setup';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: passcodeInput }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Autentikasi gagal.');
        return;
      }
      const isWeakLogin =
        configured === true && !evaluatePasscodeStrength(passcodeInput).isValid;
      setWeakPasscodeWarning(isWeakLogin);
      setConfigured(true);
      setToken(data.token);
      setPasscodeInput('');
      setConfirmPasscodeInput('');
      setShowPasscode(false);
    } catch {
      setAuthError('Tidak dapat terhubung ke server.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleChangePasscode(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setPasscodeChangeError('');
    setPasscodeChangeNotice('');

    if (!changePassStrength.isValid) {
      setPasscodeChangeError(
        changePassStrength.error ||
          'Passcode baru harus memenuhi seluruh kriteria keamanan.',
      );
      return;
    }
    if (newPassInput !== confirmNewPassInput) {
      setPasscodeChangeError('Konfirmasi passcode baru tidak cocok.');
      return;
    }

    setChangingPasscode(true);
    try {
      const res = await fetch('/api/admin/change-passcode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          currentPasscode: currentPassInput,
          newPasscode: newPassInput,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setPasscodeChangeError(data.error || 'Gagal mengganti passcode.');
        return;
      }
      if (data.token) setToken(data.token);
      setWeakPasscodeWarning(false);
      setCurrentPassInput('');
      setNewPassInput('');
      setConfirmNewPassInput('');
      setPasscodeChangeNotice(
        'Passcode pengelola berhasil diperketat & diperbarui.',
      );
    } catch {
      setPasscodeChangeError('Gagal terhubung ke server.');
    } finally {
      setChangingPasscode(false);
    }
  }

  async function handleUpdateStatus(
    id: string,
    status: BookingStatus,
  ): Promise<BookingRecord | null> {
    if (!token) return null;
    setActionError('');
    try {
      const res = await fetch(`/api/admin/bookings/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      const data = (await res.json()) as { booking?: BookingRecord; error?: string };
      if (!res.ok || !data.booking) {
        setActionError(data.error || 'Gagal memperbarui status.');
        return null;
      }
      setBookings((prev) =>
        prev.map((item) => (item.id === id ? data.booking! : item)),
      );
      if (selectedDetail?.id === id) {
        setSelectedDetail(data.booking);
      }
      onBookingsChanged();
      return data.booking;
    } catch {
      setActionError('Terjadi kesalahan saat memperbarui status.');
      return null;
    }
  }

  async function handleGoogleSignIn() {
    setActionError('');
    setGcalAuthLoading(true);
    try {
      const res = await signInGoogleCalendar();
      if (res) {
        setGcalConnected(true);
        setGcalUserEmail(res.user.email || res.user.displayName || 'Akun Google');
        setSheetSyncNotice(
          'Akun Google terhubung. Klik "Update ke Sheet Malang" untuk mengirim data pengajuan dari website ke tab Malang.',
        );
      }
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Gagal menghubungkan akun Google Workspace.',
      );
    } finally {
      setGcalAuthLoading(false);
    }
  }

  async function handleGoogleSignOut() {
    await signOutGoogleCalendar();
    setGcalConnected(false);
    setGcalUserEmail(null);
  }

  function handleApproveRequest(booking: BookingRecord) {
    void handleUpdateStatus(booking.id, 'Approved');
  }

  async function handleDeleteBooking(id: string) {
    if (!token) return;
    setActionError('');
    try {
      const res = await fetch(`/api/admin/bookings/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setActionError('Gagal menghapus data booking.');
        return;
      }
      setBookings((prev) => prev.filter((item) => item.id !== id));
      if (selectedDetail?.id === id) setSelectedDetail(null);
      onBookingsChanged();
    } catch {
      setActionError('Terjadi kesalahan saat menghapus data.');
    }
  }

  async function handleDownloadCsv() {
    if (!token) return;
    try {
      const res = await fetch('/api/admin/export.csv', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gsih-malang-bookings.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setActionError('Gagal mengunduh file CSV.');
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setSavingSettings(true);
    setSettingsNotice('');
    setActionError('');
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(settings),
      });
      if (res.status === 401) {
        setToken(null);
        return;
      }
      const data = (await res.json()) as {
        settings?: AdminHubSettings;
        error?: string;
      };
      if (!res.ok || !data.settings) {
        setActionError(data.error || 'Gagal menyimpan pengaturan.');
        return;
      }
      setSettings(data.settings);
      setSettingsDirty(false);
      setSettingsNotice('Pengaturan dan pengecualian tanggal merah berhasil disimpan.');
      onSettingsChanged();
    } catch {
      setActionError('Gagal menyimpan pengaturan ke server.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSyncAllToSheet() {
    if (!token) return;
    const websiteBookings = bookings.filter((b) => !b.id.startsWith('seed-'));
    if (websiteBookings.length === 0) {
      setActionError(
        'Belum ada data pengajuan baru dari website untuk dikirim ke Sheet Malang.',
      );
      return;
    }

    setSheetSyncLoading(true);
    setSheetSyncNotice('');
    setActionError('');
    try {
      const res = await fetch('/api/admin/bookings/sync-sheets', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as {
        ok?: boolean;
        syncedCount?: number;
        bookings?: BookingRecord[];
        error?: string;
      };
      if (!res.ok) {
        setActionError(data.error || 'Gagal menyinkronkan data ke sheet Malang.');
        return;
      }
      if (data.bookings) setBookings(data.bookings);
      setSheetSyncNotice(
        `${data.syncedCount ?? 0} data pengajuan website berhasil di-update satu arah ke sheet Malang.`,
      );
      onBookingsChanged();
    } catch {
      setActionError('Gagal terhubung ke server saat mengirim data ke sheet Malang.');
    } finally {
      setSheetSyncLoading(false);
    }
  }

  async function handleDirectPushToMalangSheet() {
    if (!token) return;
    const accessToken = getGoogleCalendarToken();
    if (!accessToken) {
      setGcalConnected(false);
      setSheetWriteConfirmOpen(false);
      setActionError(
        'Sesi Google belum aktif. Klik "Sign in with Google" terlebih dahulu.',
      );
      return;
    }

    const websiteBookings = bookings.filter((b) => !b.id.startsWith('seed-'));
    setSheetWriteConfirmOpen(false);
    if (websiteBookings.length === 0) {
      setActionError(
        'Belum ada data pengajuan baru dari website (data saat ini masih contoh awal). Isi form peminjaman atau tambah jadwal terlebih dahulu sebelum update ke Sheet Malang.',
      );
      return;
    }

    setDirectSheetSyncing(true);
    setActionError('');
    setSheetSyncNotice('');
    try {
      const result = await pushBookingsToMalangSheet(
        accessToken,
        settings.googleSpreadsheetId,
        websiteBookings,
      );

      const markRes = await fetch('/api/admin/bookings/mark-sheet-synced', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ ids: websiteBookings.map((b) => b.id) }),
      });
      if (markRes.ok) {
        const markData = (await markRes.json()) as { bookings?: BookingRecord[] };
        if (markData.bookings) setBookings(markData.bookings);
      }

      setSheetSyncNotice(
        `Berhasil update satu arah (Website → Sheet Malang): ${result.updatedCount} baris diperbarui, ${result.insertedCount} baris baru ditambahkan.${result.warning ? ` Peringatan: ${result.warning}` : ''}`,
      );
      onBookingsChanged();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Gagal menulis data website ke Google Sheet tab Malang.',
      );
    } finally {
      setDirectSheetSyncing(false);
    }
  }

  async function handlePullFromMalangSheet() {
    if (!token) return;
    const accessToken = getGoogleCalendarToken();
    if (!accessToken) {
      setGcalConnected(false);
      setActionError(
        'Sesi Google belum aktif. Klik "Sign in with Google" terlebih dahulu.',
      );
      return;
    }

    setSheetPullLoading(true);
    sheetPullBusyRef.current = true;
    setActionError('');
    setSheetSyncNotice('');
    try {
      const sheet = await readMalangSheetEvents(
        accessToken,
        settings.googleSpreadsheetId,
      );
      if (sheet.events.length === 0) {
        setActionError(
          'Tidak ada event valid yang terbaca dari sheet Malang. Sinkronisasi dibatalkan; data website tidak diubah.',
        );
        return;
      }

      const sendSyncRequest = (confirmDelete: boolean) =>
        fetch('/api/admin/bookings/sync-from-sheet', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ events: sheet.events, confirmDelete }),
        });

      let res = await sendSyncRequest(false);
      let data = (await res.json()) as {
        ok?: boolean;
        updated?: string[];
        created?: string[];
        deleted?: string[];
        skipped?: number;
        bookings?: BookingRecord[];
        confirmationRequired?: boolean;
        deletionCount?: number;
        syncedCount?: number;
        error?: string;
      };
      if (!res.ok && data.confirmationRequired) {
        const confirmed = window.confirm(
          `Sheet akan menghapus ${data.deletionCount ?? data.deleted?.length ?? 0} dari ${data.syncedCount ?? 0} booking tersinkron (lebih dari 30%). Lanjutkan penghapusan?`,
        );
        if (!confirmed) {
          setActionError('Sinkronisasi dibatalkan. Tidak ada perubahan yang diterapkan.');
          return;
        }
        res = await sendSyncRequest(true);
        data = (await res.json()) as typeof data;
      }
      if (!res.ok) {
        setActionError(data.error || 'Gagal menarik data dari sheet Malang.');
        return;
      }
      if (data.bookings) setBookings(data.bookings);
      const parts = [
        `${data.updated?.length ?? 0} diperbarui`,
        `${data.created?.length ?? 0} baru ditambahkan`,
        `${data.deleted?.length ?? 0} dihapus`,
      ];
      if ((data.skipped ?? 0) > 0) parts.push(`${data.skipped} baris dilewati`);
      setSheetSyncNotice(
        `Tarik dari Sheet Malang (Sheet → Website): ${parts.join(', ')}.`,
      );
      onBookingsChanged();
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Gagal membaca data dari Google Sheet tab Malang.',
      );
    } finally {
      setSheetPullLoading(false);
      sheetPullBusyRef.current = false;
    }
  }

  async function handleCreateSpecialBooking(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setSpecialError('');

    const paxCount = Number(specialForm.participantCount) || 0;
    const effectiveLayout =
      specialForm.room === 'Meeting Room' ? undefined : specialForm.layout;
    const maxCap = getMaxBookingCapacity(specialForm.room, effectiveLayout);
    if (paxCount < 1 || paxCount > maxCap) {
      setSpecialError(
        `Jumlah peserta (${paxCount} pax) harus antara 1 sampai ${maxCap} pax untuk ${specialForm.room}${effectiveLayout ? ` (${effectiveLayout})` : ''}.`,
      );
      return;
    }

    setSavingSpecial(true);
    try {
      const res = await fetch('/api/admin/bookings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...specialForm,
          participantCount: paxCount,
          layout: effectiveLayout,
        }),
      });
      const data = (await res.json()) as {
        booking?: BookingRecord;
        error?: string;
      };
      if (!res.ok || !data.booking) {
        setSpecialError(data.error || 'Gagal menambahkan jadwal khusus.');
        return;
      }
      setBookings((prev) => [...prev, data.booking!]);
      setSpecialModalOpen(false);
      setSpecialForm((f) => ({
        ...f,
        organizationName: '',
        eventName: '',
        eventDescription: '',
        renterName: '',
        renterPhone: '',
        renterEmail: '',
        documentUrl: '',
      }));
      onBookingsChanged();
    } catch {
      setSpecialError('Gagal terhubung ke server.');
    } finally {
      setSavingSpecial(false);
    }
  }

  function openEditModal(booking: BookingRecord) {
    setEditError('');
    setEditingBooking(booking);
    setEditForm({
      startDate: booking.startDate,
      endDate: booking.endDate,
      startTime: booking.startTime,
      endTime: booking.endTime,
      room: booking.room,
      layout: booking.layout || 'Classroom (meja & kursi)',
      picGsih: booking.picGsih,
      status: booking.status,
      adminNote: booking.adminNote || '',
    });
  }

  const editConflicts = useMemo(() => {
    if (!editingBooking) return [];
    if (editForm.status === 'Rejected' || editForm.status === 'Canceled') return [];
    if (
      !editForm.startDate ||
      !editForm.endDate ||
      !editForm.startTime ||
      !editForm.endTime ||
      timeToMinutes(editForm.startTime) >= timeToMinutes(editForm.endTime)
    ) {
      return [];
    }
    return findConflictingBookings(
      bookings,
      {
        room: editForm.room,
        startDate: editForm.startDate,
        endDate: editForm.endDate,
        startTime: editForm.startTime,
        endTime: editForm.endTime,
      },
      editingBooking.id,
    );
  }, [bookings, editingBooking, editForm]);

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !editingBooking) return;
    setEditError('');

    if (editForm.startDate > editForm.endDate) {
      setEditError('Tanggal mulai tidak boleh melewati tanggal selesai.');
      return;
    }
    if (timeToMinutes(editForm.startTime) >= timeToMinutes(editForm.endTime)) {
      setEditError('Jam selesai harus lebih akhir dari jam mulai.');
      return;
    }
    if (editConflicts.length > 0) {
      setEditError(
        `Jadwal baru bentrok dengan "${editConflicts[0].eventName}" (${editConflicts[0].startTime}–${editConflicts[0].endTime} WIB).`,
      );
      return;
    }

    setSavingEdit(true);
    try {
      const res = await fetch(`/api/admin/bookings/${editingBooking.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          startDate: editForm.startDate,
          endDate: editForm.endDate,
          startTime: editForm.startTime,
          endTime: editForm.endTime,
          room: editForm.room,
          layout: editForm.room === 'Meeting Room' ? undefined : editForm.layout,
          picGsih: editForm.picGsih,
          status: editForm.status,
          adminNote: editForm.adminNote,
        }),
      });
      const data = (await res.json()) as {
        booking?: BookingRecord;
        error?: string;
      };
      if (!res.ok || !data.booking) {
        setEditError(data.error || 'Gagal menyimpan perubahan jadwal.');
        return;
      }
      setBookings((prev) =>
        prev.map((item) => (item.id === editingBooking.id ? data.booking! : item)),
      );
      if (selectedDetail?.id === editingBooking.id) {
        setSelectedDetail(data.booking);
      }
      setEditingBooking(null);
      onBookingsChanged();
    } catch {
      setEditError('Gagal terhubung ke server.');
    } finally {
      setSavingEdit(false);
    }
  }

  const filteredBookings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookings
      .filter((b) => {
        if (statusFilter !== 'Semua' && b.status !== statusFilter) return false;
        if (q) {
          const hay =
            `${b.bookingCode} ${b.organizationName} ${b.eventName} ${b.renterName} ${b.room}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (bookingSort === 'name-asc' || bookingSort === 'name-desc') {
          const nameDiff = a.eventName.localeCompare(b.eventName, 'id');
          if (nameDiff !== 0) return bookingSort === 'name-asc' ? nameDiff : -nameDiff;
        } else {
          const timeDiff = (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0);
          if (timeDiff !== 0) return bookingSort === 'newest' ? -timeDiff : timeDiff;
        }
        return a.bookingCode.localeCompare(b.bookingCode);
      });
  }, [bookings, statusFilter, searchQuery, bookingSort]);

  const upcomingHolidayEntries = useMemo(
    () =>
      Object.entries(holidays)
        .filter(([date]) => date >= toDateKey(new Date()))
        .sort(([dateA], [dateB]) => dateA.localeCompare(dateB)),
    [holidays],
  );
  const operationalHolidayOverrideSet = useMemo(
    () => new Set(settings.operationalHolidayOverrides || []),
    [settings.operationalHolidayOverrides],
  );

  if (!isOpen) {
    return null;
  }

  if (!token) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pengelola-auth-title"
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-sm"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-2xl"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#006DB0]">
                <Lock className="h-5 w-5" />
              </div>
              <div>
                <h2
                  id="pengelola-auth-title"
                  className="font-display text-xl font-bold text-slate-900"
                >
                  Panel Pengelola GSIH Malang
                </h2>
                <p className="text-xs text-slate-500">
                  {configured === false
                    ? 'Buat passcode pengelola untuk akses spreadsheet & persetujuan'
                    : 'Masuk untuk kelola spreadsheet pengajuan & konfirmasi WhatsApp'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup panel pengelola"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
            {configured === false && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">
                <strong>Setup Pertama Kali:</strong> Belum ada passcode tersimpan di server. Buat passcode yang kuat untuk mengunci Panel Pengelola (kata umum seperti <code>admin</code> atau <code>pengelola</code> ditolak).
              </div>
            )}

            <div>
              <label
                htmlFor="adminPasscode"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                {configured === false
                  ? 'Passcode Pengelola Baru (min. 10 karakter kuat)'
                  : 'Passcode Pengelola'}
              </label>
              <div className="relative">
                <input
                  id="adminPasscode"
                  type={showPasscode ? 'text' : 'password'}
                  required
                  minLength={configured === false ? 10 : 1}
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="Masukkan passcode..."
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white pl-3.5 pr-11 text-sm text-slate-900 focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((v) => !v)}
                  aria-label={showPasscode ? 'Sembunyikan passcode' : 'Lihat passcode'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  {showPasscode ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {configured === false && (
              <>
                <div>
                  <label
                    htmlFor="confirmAdminPasscode"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Konfirmasi Passcode Baru
                  </label>
                  <input
                    id="confirmAdminPasscode"
                    type={showPasscode ? 'text' : 'password'}
                    required
                    minLength={10}
                    value={confirmPasscodeInput}
                    onChange={(e) => setConfirmPasscodeInput(e.target.value)}
                    placeholder="Ulangi passcode baru..."
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-[#006DB0] focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/25"
                  />
                </div>

                <ul className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px]">
                  <li className={setupStrength.minLength ? 'font-medium text-emerald-700' : 'text-slate-600'}>
                    {setupStrength.minLength ? '✓' : '•'} Minimal 10 karakter
                  </li>
                  <li className={setupStrength.hasUpperAndLower ? 'font-medium text-emerald-700' : 'text-slate-600'}>
                    {setupStrength.hasUpperAndLower ? '✓' : '•'} Kombinasi huruf besar (A–Z) &amp; huruf kecil (a–z)
                  </li>
                  <li className={setupStrength.hasDigitAndSymbol ? 'font-medium text-emerald-700' : 'text-slate-600'}>
                    {setupStrength.hasDigitAndSymbol ? '✓' : '•'} Mengandung angka (0–9) &amp; simbol (!@#$...)
                  </li>
                  <li className={setupStrength.noCommonWordOrSpace ? 'font-medium text-emerald-700' : 'text-slate-600'}>
                    {setupStrength.noCommonWordOrSpace ? '✓' : '•'} Tanpa spasi &amp; kata umum (admin, pengelola, password, gsih)
                  </li>
                  <li
                    className={
                      confirmPasscodeInput.length > 0 && passcodeInput === confirmPasscodeInput
                        ? 'font-medium text-emerald-700'
                        : 'text-slate-600'
                    }
                  >
                    {confirmPasscodeInput.length > 0 && passcodeInput === confirmPasscodeInput
                      ? '✓'
                      : '•'}{' '}
                    Konfirmasi passcode cocok
                  </li>
                </ul>
              </>
            )}

            {authError && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={
                authLoading ||
                configured === null ||
                (configured === false &&
                  (!setupStrength.isValid ||
                    passcodeInput !== confirmPasscodeInput))
              }
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-[#006DB0] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#00588F] disabled:cursor-not-allowed disabled:opacity-55"
            >
              {authLoading
                ? 'Memverifikasi...'
                : configured === false
                  ? 'Aktifkan Passcode Kuat'
                  : 'Masuk ke Panel Pengelola'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pengelola-dashboard-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full sm:max-w-[96vw] xl:max-w-[1360px] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-slate-50 p-5 sm:p-6 shadow-2xl"
      >
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="pengelola-dashboard-title"
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900"
            >
              Panel Pengelola &amp; Spreadsheet GSIH
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Kelola permohonan ruangan, ekspor spreadsheet CSV/Google Sheets, dan kirim auto-respon konfirmasi ke penyewa.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setActiveTab('spreadsheet')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                  activeTab === 'spreadsheet'
                    ? 'bg-white text-[#006DB0] shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Data Spreadsheet</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('integrasi')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors ${
                  activeTab === 'integrasi'
                    ? 'bg-white text-[#006DB0] shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                <Settings className="h-4 w-4" />
                <span>Integrasi &amp; WA</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setToken(null)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" />
              <span>Keluar</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup panel pengelola"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

      {weakPasscodeWarning && !usingEnvPasscode && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <div className="flex items-start sm:items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5 sm:mt-0" />
            <span>
              <strong>Passcode saat ini terlalu lemah.</strong> Segera ganti dengan passcode minimal 10 karakter (kombinasi huruf besar, huruf kecil, angka, dan simbol).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('integrasi')}
            className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700 whitespace-nowrap"
          >
            Perbarui Passcode Sekarang
          </button>
        </div>
      )}

      {actionError && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-900">
          {actionError}
        </div>
      )}

      {activeTab === 'spreadsheet' ? (
        <div className="mt-6 space-y-4">
          {/* Google Sheets Live Integration Bar */}
          <div className="rounded-2xl border border-sky-200 bg-white p-4 space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start sm:items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-[#006DB0]">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-bold text-slate-900">
                    Integrasi Satu Arah: Website &rarr; Sheet Malang
                  </p>
                  {gcalConnected ? (
                    <p className="text-xs text-emerald-700 font-medium">
                      Terhubung sebagai {gcalUserEmail} &middot; Target:{' '}
                      <span className="font-mono">
                        {settings.googleSpreadsheetId || DEFAULT_MALANG_SPREADSHEET_ID}
                      </span>{' '}
                      (Tab Malang)
                    </p>
                  ) : (
                    <div className="space-y-0.5 text-xs text-slate-600">
                      <p>
                        Hubungkan akun Google untuk mengirim data pengajuan dari website langsung ke tab Sheet Malang.
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Akun Google pengelola yang didukung:{' '}
                        <span className="font-mono text-slate-700">
                          {AUTHORIZED_MALANG_SHEET_EMAILS.join(', ')}
                        </span>
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {gcalConnected ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSheetWriteConfirmOpen(true)}
                    disabled={directSheetSyncing}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                  >
                    <UploadCloud className="h-3.5 w-3.5" />
                    <span>
                      {directSheetSyncing
                        ? 'Mengirim ke Sheet...'
                        : `Update ke Sheet Malang (${bookings.filter((b) => !b.id.startsWith('seed-')).length})`}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePullFromMalangSheet}
                    disabled={sheetPullLoading || directSheetSyncing}
                    title="Tarik perubahan terbaru dari tab sheet Malang ke website"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#006DB0] bg-white px-3.5 text-xs font-semibold text-[#006DB0] hover:bg-blue-50 disabled:opacity-60"
                  >
                    <DownloadCloud
                      className={`h-3.5 w-3.5 ${sheetPullLoading ? 'animate-pulse' : ''}`}
                    />
                    <span>
                      {sheetPullLoading ? 'Menarik dari Sheet...' : 'Tarik dari Sheet Malang'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleGoogleSignOut}
                    className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                  >
                    Putuskan
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={gcalAuthLoading}
                  className="gsi-material-button inline-flex min-h-[40px] items-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 48 48"
                    xmlns="http://www.w3.org/2000/svg"
                    aria-hidden="true"
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                  <span>
                    {gcalAuthLoading ? 'Menghubungkan...' : 'Sign in with Google'}
                  </span>
                </button>
              )}
            </div>

            {sheetSyncNotice && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                {sheetSyncNotice}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari kode, acara, penyewa..."
                  className="min-h-[42px] w-full sm:w-64 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 focus:border-[#006DB0] focus:outline-none"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'Semua' | BookingStatus)
                }
                aria-label="Filter status booking"
                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
              >
                <option value="Semua">Semua Status</option>
                {BOOKING_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>

              <select
                value={bookingSort}
                onChange={(e) =>
                  setBookingSort(e.target.value as typeof bookingSort)
                }
                aria-label="Urutkan booking"
                className="min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
              >
                <option value="newest">Terbaru</option>
                <option value="oldest">Terlama</option>
                <option value="name-asc">Nama Acara (A-Z)</option>
                <option value="name-desc">Nama Acara (Z-A)</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => token && void loadAdminData(token)}
                disabled={loadingData}
                title="Muat ulang daftar pengajuan terbaru dari server"
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <RefreshCw
                  className={`h-4 w-4 ${loadingData ? 'animate-spin' : ''}`}
                />
                <span>{loadingData ? 'Memuat...' : 'Muat Ulang'}</span>
              </button>

              {settings.googleSheetWebhookUrl && (
                <button
                  type="button"
                  onClick={handleSyncAllToSheet}
                  disabled={sheetSyncLoading}
                  title="Kirim data pengajuan website ke tab sheet Malang"
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs sm:text-sm font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`h-4 w-4 ${sheetSyncLoading ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {sheetSyncLoading ? 'Mengirim...' : 'Kirim ke Sheet Malang'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setSpecialError('');
                  setSpecialModalOpen(true);
                }}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#006DB0] px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-[#00588F] whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>Tambah Jadwal Khusus (Sabtu/Minggu)</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadCsv}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4" />
                <span>Export Spreadsheet (.CSV)</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Total pengajuan tersimpan:{' '}
                <strong className="text-slate-900">{bookings.length}</strong>
              </span>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() => setStatusFilter('Need Approval')}
                className="font-semibold text-amber-700 hover:underline"
              >
                Need Approval:{' '}
                {bookings.filter((b) => b.status === 'Need Approval').length}
              </button>
            </div>
            {(statusFilter !== 'Semua' || searchQuery.trim() !== '') && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('Semua');
                  setSearchQuery('');
                }}
                className="font-semibold text-[#006DB0] hover:underline"
              >
                Tampilkan Semua ({bookings.length})
              </button>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white">
            {tableScrollState.hasOverflow && (
              <div className="sticky top-0 z-20 rounded-t-2xl border-b border-slate-200 bg-slate-50/95 px-3 sm:px-4 py-2.5 space-y-2 backdrop-blur-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-600">
                    Geser tabel dengan tombol kiri/kanan, seret area tabel, atau geser scrollbar di atas/bawah.
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!tableScrollState.canScrollLeft}
                      onClick={() => handleScrollArrowClick(-1)}
                      onPointerDown={(e) => startHoldScroll(-1, e)}
                      onPointerUp={stopHoldScroll}
                      onPointerLeave={stopHoldScroll}
                      onPointerCancel={stopHoldScroll}
                      title="Geser tabel ke kiri (klik atau tekan & tahan)"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:border-[#006DB0] hover:bg-sky-50 hover:text-[#006DB0] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer select-none"
                    >
                      <ChevronLeft className="h-4 w-4" />
                      <span>Geser Kiri</span>
                    </button>
                    <button
                      type="button"
                      disabled={!tableScrollState.canScrollRight}
                      onClick={() => handleScrollArrowClick(1)}
                      onPointerDown={(e) => startHoldScroll(1, e)}
                      onPointerUp={stopHoldScroll}
                      onPointerLeave={stopHoldScroll}
                      onPointerCancel={stopHoldScroll}
                      title="Geser tabel ke kanan (klik atau tekan & tahan)"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:border-[#006DB0] hover:bg-sky-50 hover:text-[#006DB0] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer select-none"
                    >
                      <span>Geser Kanan</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div
                  ref={topScrollRef}
                  onScroll={handleTopBarScroll}
                  onWheel={handleTopBarWheel}
                  aria-label="Penggeser horizontal tabel bagian atas"
                  className="gsih-scrollbar-x min-h-[14px] overflow-x-auto overflow-y-hidden"
                >
                  <div ref={topSpacerRef} className="h-px" />
                </div>
              </div>
            )}

            <div
              ref={tableScrollRef}
              onScroll={handleMainTableScroll}
              onMouseDown={handleTableMouseDown}
              onMouseMove={handleTableMouseMove}
              onMouseUp={stopTableDrag}
              onMouseLeave={stopTableDrag}
              onWheel={handleTableWheel}
              className={`gsih-scrollbar-x overflow-x-auto ${
                tableScrollState.hasOverflow ? 'rounded-b-2xl' : 'rounded-2xl'
              } ${
                tableScrollState.hasOverflow
                  ? isDraggingTable
                    ? 'cursor-grabbing select-none'
                    : 'cursor-grab'
                  : ''
              }`}
            >
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 sm:px-4 py-3 whitespace-nowrap">Kode &amp; Waktu</th>
                    <th className="px-3 sm:px-4 py-3 min-w-[200px]">Acara &amp; Penyelenggara</th>
                    <th className="px-3 sm:px-4 py-3 whitespace-nowrap">Ruangan &amp; Layout</th>
                    <th className="px-3 sm:px-4 py-3 whitespace-nowrap">Penyewa &amp; PIC</th>
                    <th className="px-3 sm:px-4 py-3 whitespace-nowrap">Status</th>
                    <th className="px-3 sm:px-4 py-3 text-right whitespace-nowrap">Aksi Pengelola</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {loadingData ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Memuat data spreadsheet...
                      </td>
                    </tr>
                  ) : filteredBookings.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Belum ada data pengajuan yang sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    filteredBookings.map((b) => {
                      const waPhone = normalizePhoneForWhatsApp(b.renterPhone);
                      const approvedReplyUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(
                        buildAutoResponseMessage(
                          b,
                          settings.autoResponseTemplate ||
                            DEFAULT_APPROVED_AUTO_RESPONSE,
                        ),
                      )}`;
                      const rejectedReplyUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(
                        buildAutoResponseMessage(
                          b,
                          settings.autoResponseRejectedTemplate ||
                            DEFAULT_REJECTED_AUTO_RESPONSE,
                        ),
                      )}`;
                      const rescheduleReplyUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(
                        buildAutoResponseMessage(
                          b,
                          settings.autoResponseRescheduleTemplate ||
                            DEFAULT_RESCHEDULE_AUTO_RESPONSE,
                        ),
                      )}`;

                      return (
                        <tr key={b.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-3 align-top whitespace-nowrap">
                            <div className="font-mono font-semibold text-[#006DB0] tabular-nums">
                              {b.bookingCode}
                            </div>
                            <div className="mt-0.5 text-slate-700 tabular-nums">
                              {formatShortDate(b.startDate)}
                            </div>
                            <div className="font-mono text-slate-500 tabular-nums">
                              {b.startTime}–{b.endTime} WIB
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                              Masuk: {formatSubmittedTimestamp(b.createdAt)}
                            </div>
                          </td>

                          <td className="px-4 py-3 align-top max-w-xs">
                            <div className="font-semibold text-slate-900">
                              {b.eventName}
                            </div>
                            <div className="mt-0.5 text-slate-600">
                              {b.organizationName} · {b.eventType} ({b.participantCount} pax)
                            </div>
                          </td>

                          <td className="px-4 py-3 align-top whitespace-nowrap">
                            <div className="font-semibold text-slate-900">{b.room}</div>
                            {b.layout && (
                              <div className="mt-0.5 text-slate-500">{b.layout}</div>
                            )}
                          </td>

                          <td className="px-4 py-3 align-top whitespace-nowrap">
                            <div className="font-semibold text-slate-900">
                              {b.renterName}
                            </div>
                            <div className="text-slate-600 tabular-nums">
                              {b.renterPhone}
                            </div>
                            <div className="text-slate-500">PIC: {b.picGsih}</div>
                          </td>

                          <td className="px-4 py-3 align-top whitespace-nowrap">
                            <select
                              value={b.status}
                              aria-label={`Ubah status ${b.eventName}`}
                              onChange={(e) => {
                                const nextStatus = e.target.value as BookingStatus;
                                if (nextStatus === 'Approved') {
                                  handleApproveRequest(b);
                                } else {
                                  void handleUpdateStatus(b.id, nextStatus);
                                }
                              }}
                              className={`min-h-[34px] rounded-lg border px-2.5 py-1 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#00ADE5]/40 ${
                                b.status === 'Approved' || b.status === 'Done'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : b.status === 'Upcoming'
                                    ? 'border-sky-200 bg-sky-50 text-[#006DB0]'
                                    : b.status === 'Rejected' || b.status === 'Canceled'
                                      ? 'border-rose-200 bg-rose-50 text-rose-600'
                                      : 'border-amber-200 bg-amber-50 text-amber-700'
                              }`}
                            >
                              {BOOKING_STATUS_OPTIONS.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                            <div className="mt-1 text-[11px] text-slate-400">
                              {b.spreadsheetSynced ? 'Sheets Tersinkron' : 'Tersimpan Lokal'}
                            </div>
                          </td>

                          <td className="px-3 sm:px-4 py-3 align-top text-right whitespace-nowrap">
                            <div className="inline-flex flex-col items-end gap-1.5">
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => setSelectedDetail(b)}
                                  title="Lihat detail & tanda tangan"
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                                >
                                  <Eye className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditModal(b)}
                                  title="Edit / sesuaikan jadwal ke hari atau jam lain"
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sky-200 text-[#006DB0] hover:bg-sky-50 cursor-pointer"
                                >
                                  <CalendarClock className="h-4 w-4" />
                                </button>
                                {(b.status === 'Approved' ||
                                  b.status === 'Upcoming' ||
                                  b.status === 'Done') && (
                                  b.googleCalendarHtmlLink ? (
                                    <a
                                      href={b.googleCalendarHtmlLink}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Sudah masuk Google Calendar · Klik untuk melihat"
                                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
                                    >
                                      <CalendarCheck className="h-3.5 w-3.5" />
                                      <span>Di Calendar</span>
                                    </a>
                                  ) : (
                                    <a
                                      href={buildGoogleCalendarTemplateUrl(b)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Tambahkan event ini secara manual ke Google Calendar"
                                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 text-[11px] font-semibold text-[#006DB0] hover:bg-sky-100 whitespace-nowrap cursor-pointer"
                                    >
                                      <CalendarPlus className="h-3.5 w-3.5" />
                                      <span>Add to Google Calendar</span>
                                    </a>
                                  )
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteBooking(b.id)}
                                  title="Hapus data"
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>

                              <div className="flex items-center justify-end gap-1">
                                <a
                                  href={approvedReplyUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Kirim auto-respon pengajuan diterima & disetujui ke WhatsApp Penyewa"
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 whitespace-nowrap cursor-pointer"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                  <span>WA Setuju</span>
                                </a>
                                <a
                                  href={rejectedReplyUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Kirim auto-respon informasi pengajuan belum kami terima ke WhatsApp Penyewa"
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 whitespace-nowrap cursor-pointer"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                  <span>WA Belum Terima</span>
                                </a>
                                <a
                                  href={rescheduleReplyUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Kirim auto-respon informasi pengajuan penyewaan kami geser pada jadwal lain ke WhatsApp Penyewa"
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 whitespace-nowrap cursor-pointer"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                  <span>WA Geser Jadwal</span>
                                </a>
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-6 grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-7 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
          >
            <h3 className="font-display text-lg font-bold text-slate-900">
              Pengaturan WhatsApp, Google Form &amp; Spreadsheet
            </h3>

            <div>
              <label
                htmlFor="waNumber"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Nomor WhatsApp Pengelola (format 628...)
              </label>
              <input
                id="waNumber"
                type="text"
                required
                value={settings.whatsappNumber}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, whatsappNumber: e.target.value }))
                }
                placeholder="6285113791454"
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 font-mono text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="googleSpreadsheetId"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                ID / Link Google Spreadsheet (Terkunci ke Tab Malang)
              </label>
              <input
                id="googleSpreadsheetId"
                type="text"
                value={settings.googleSpreadsheetId || ''}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    googleSpreadsheetId: e.target.value,
                  }))
                }
                placeholder={DEFAULT_MALANG_SPREADSHEET_ID}
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 font-mono text-xs sm:text-sm"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Masukkan ID atau link Google Spreadsheet Program &amp; Event Tracker untuk sinkronisasi langsung dengan tab <strong>Malang</strong> melalui akun Google Anda.
              </p>
            </div>

            <div>
              <label
                htmlFor="sheetWebhook"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                URL Webhook Google Apps Script (Opsional / Otomatis Server ke Sheet Malang)
              </label>
              <input
                id="sheetWebhook"
                type="url"
                value={settings.googleSheetWebhookUrl}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    googleSheetWebhookUrl: e.target.value,
                  }))
                }
                placeholder="https://script.google.com/macros/s/.../exec"
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="googleFormUrl"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Link Direct Google Form (Opsional)
              </label>
              <input
                id="googleFormUrl"
                type="url"
                value={settings.googleFormUrl}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, googleFormUrl: e.target.value }))
                }
                placeholder="https://forms.gle/..."
                className="min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="autoResponseTemplate"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Template Auto-Respon WA: Pengajuan Diterima &amp; Disetujui
              </label>
              <textarea
                id="autoResponseTemplate"
                rows={4}
                required
                value={settings.autoResponseTemplate}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setSettingsDirty(true);
                  setSettingsNotice('');
                  setSettings((s) => ({
                    ...s,
                    autoResponseTemplate: nextVal,
                  }));
                }}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs leading-relaxed"
              />
            </div>

            <div>
              <label
                htmlFor="autoResponseRejectedTemplate"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Template Auto-Respon WA: Pengajuan Belum Kami Terima
              </label>
              <textarea
                id="autoResponseRejectedTemplate"
                rows={3}
                required
                value={
                  settings.autoResponseRejectedTemplate ??
                  DEFAULT_REJECTED_AUTO_RESPONSE
                }
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setSettingsDirty(true);
                  setSettingsNotice('');
                  setSettings((s) => ({
                    ...s,
                    autoResponseRejectedTemplate: nextVal,
                  }));
                }}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs leading-relaxed"
              />
            </div>

            <div>
              <label
                htmlFor="autoResponseRescheduleTemplate"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Template Auto-Respon WA: Pengajuan Penyewaan Digeser ke Jadwal Lain
              </label>
              <textarea
                id="autoResponseRescheduleTemplate"
                rows={3}
                required
                value={
                  settings.autoResponseRescheduleTemplate ??
                  DEFAULT_RESCHEDULE_AUTO_RESPONSE
                }
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setSettingsDirty(true);
                  setSettingsNotice('');
                  setSettings((s) => ({
                    ...s,
                    autoResponseRescheduleTemplate: nextVal,
                  }));
                }}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-xs leading-relaxed"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Placeholder tersedia: {'{nama_penyewa}'}, {'{nama_acara}'},{' '}
                {'{instansi}'}, {'{kode_booking}'}, {'{ruangan}'}, {'{tanggal}'},{' '}
                {'{jam}'}.
              </p>
            </div>

            <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <h4 className="text-sm font-bold text-slate-900">
                Pengecualian Tanggal Merah
              </h4>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Aktifkan tanggal tertentu agar tetap bisa dibooking meski tercatat
                sebagai libur nasional/cuti bersama. Perubahan berlaku setelah
                klik Simpan Pengaturan. Akhir pekan tetap libur operasional.
              </p>
              {upcomingHolidayEntries.length > 0 ? (
                <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
                  {upcomingHolidayEntries.map(([date, holidayName]) => {
                    const isOperational =
                      operationalHolidayOverrideSet.has(date);
                    const isWeekend =
                      getDayOperationalInfo(date, holidays).isWeekend;
                    return (
                      <label
                        key={date}
                        className={`flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-3 ${
                          isWeekend ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isOperational}
                          disabled={isWeekend}
                          onChange={(event) => {
                            const nextOverrides = new Set(
                              settings.operationalHolidayOverrides || [],
                            );
                            if (event.target.checked) {
                              nextOverrides.add(date);
                            } else {
                              nextOverrides.delete(date);
                            }
                            setSettings((current) => ({
                              ...current,
                              operationalHolidayOverrides: [
                                ...nextOverrides,
                              ].sort(),
                            }));
                            setSettingsDirty(true);
                            setSettingsNotice('');
                          }}
                          className="mt-0.5 h-4 w-4 shrink-0 accent-[#006DB0]"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-semibold text-slate-800">
                            {formatIndonesianDate(date)}
                          </span>
                          <span className="mt-0.5 block text-xs text-slate-600">
                            {holidayName}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 text-[11px] font-semibold ${
                            isWeekend
                              ? 'text-slate-500'
                              : isOperational
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {isWeekend
                            ? 'Akhir pekan'
                            : isOperational
                              ? 'Dibuka'
                              : 'Libur'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-3 rounded-lg border border-dashed border-slate-300 bg-white p-3 text-xs text-slate-600">
                  Tidak ada tanggal merah mendatang yang tersedia dari kalender.
                </p>
              )}
            </section>

            {settingsDirty && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                Ada perubahan pengaturan yang belum disimpan. Klik &ldquo;Simpan Pengaturan&rdquo; untuk menerapkannya.
              </p>
            )}

            {settingsNotice && (
              <p className="text-xs font-semibold text-emerald-700">
                {settingsNotice}
              </p>
            )}

            {sheetSyncNotice && (
              <p className="text-xs font-semibold text-[#006DB0]">
                {sheetSyncNotice}
              </p>
            )}

            {actionError && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {actionError}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#006DB0] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#00588F] disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                <span>{savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
              </button>

              <button
                type="button"
                onClick={handleSyncAllToSheet}
                disabled={!settings.googleSheetWebhookUrl || sheetSyncLoading}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs sm:text-sm font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
              >
                <UploadCloud className="h-4 w-4" />
                <span>
                  {sheetSyncLoading
                    ? 'Mengirim...'
                    : 'Kirim Semua ke Sheet Malang'}
                </span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Apps Script Webhook (Khusus Sheet Malang)
                </h3>
                <p className="text-[11px] font-medium text-emerald-700">
                  Terkunci ke tab Malang &middot; Sinkron satu arah (Website &rarr; Sheet Malang)
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(APPS_SCRIPT_SNIPPET);
                    setCopiedScript(true);
                    setTimeout(() => setCopiedScript(false), 2000);
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-[#006DB0] hover:bg-sky-100"
              >
                {copiedScript ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Salin Kode</span>
                  </>
                )}
              </button>
            </div>
            <ol className="list-decimal pl-4 space-y-1 text-xs text-slate-600 leading-relaxed">
              <li>
                Buka Google Spreadsheet <strong>Program &amp; Event Tracker</strong>, lalu masuk ke{' '}
                <strong>Extensions &rarr; Apps Script</strong>.
              </li>
              <li>
                Hapus kode bawaan dan tempel kode di bawah. Script ini bekerja satu arah (<strong>Website &rarr; Sheet Malang</strong>) serta otomatis mengisi kolom termasuk{' '}
                <strong>Short Description (1 paragraph)</strong>, <strong>Jenis Peserta</strong>, dan{' '}
                <strong>Document/ToR Link</strong>.
              </li>
              <li>
                Klik <strong>Deploy &rarr; New deployment &rarr; Web app</strong> (Execute as:{' '}
                <strong>Me</strong>, Who has access: <strong>Anyone</strong>), lalu tempel URL-nya di kolom sebelah kiri.
              </li>
            </ol>
            <pre className="max-h-80 overflow-auto rounded-xl bg-slate-900 p-3.5 font-mono text-[11px] text-slate-100 leading-relaxed">
              {APPS_SCRIPT_SNIPPET}
            </pre>

            <div className="mt-4 border-t border-slate-200 pt-4 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#006DB0]" />
                <h4 className="font-display text-base font-bold text-slate-900">
                  Keamanan &amp; Passcode Panel Pengelola
                </h4>
              </div>

              {usingEnvPasscode ? (
                <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 leading-relaxed">
                  Passcode pengelola saat ini dikelola melalui environment variable{' '}
                  <code className="font-mono font-semibold text-slate-800">ADMIN_PASSCODE</code>{' '}
                  pada pengaturan Secrets server.
                </p>
              ) : (
                <form onSubmit={handleChangePasscode} className="space-y-2.5 text-xs">
                  <div>
                    <label
                      htmlFor="currentPassInput"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      Passcode Saat Ini
                    </label>
                    <input
                      id="currentPassInput"
                      type="password"
                      required
                      value={currentPassInput}
                      onChange={(e) => setCurrentPassInput(e.target.value)}
                      placeholder="Masukkan passcode aktif..."
                      className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="newPassInput"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      Passcode Baru (min. 10 karakter kuat)
                    </label>
                    <input
                      id="newPassInput"
                      type="password"
                      required
                      minLength={10}
                      value={newPassInput}
                      onChange={(e) => setNewPassInput(e.target.value)}
                      placeholder="Kombinasi huruf besar, kecil, angka & simbol"
                      className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="confirmNewPassInput"
                      className="block font-semibold text-slate-700 mb-1"
                    >
                      Konfirmasi Passcode Baru
                    </label>
                    <input
                      id="confirmNewPassInput"
                      type="password"
                      required
                      minLength={10}
                      value={confirmNewPassInput}
                      onChange={(e) => setConfirmNewPassInput(e.target.value)}
                      placeholder="Ulangi passcode baru..."
                      className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                    />
                  </div>

                  {newPassInput && !changePassStrength.isValid && (
                    <p className="text-[11px] font-medium text-amber-700">
                      {changePassStrength.error}
                    </p>
                  )}

                  {passcodeChangeError && (
                    <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                      {passcodeChangeError}
                    </p>
                  )}

                  {passcodeChangeNotice && (
                    <p className="text-xs font-semibold text-emerald-700">
                      {passcodeChangeNotice}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={
                      changingPasscode ||
                      !currentPassInput ||
                      !changePassStrength.isValid ||
                      newPassInput !== confirmNewPassInput
                    }
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#006DB0] px-4 font-semibold text-white hover:bg-[#00588F] disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    <KeyRound className="h-4 w-4" />
                    <span>
                      {changingPasscode ? 'Menyimpan...' : 'Perbarui Passcode Pengelola'}
                    </span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Detail Modal for Pengelola */}
      {selectedDetail && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 pb-3">
              <div>
                <p className="font-mono text-xs font-semibold text-[#006DB0]">
                  {selectedDetail.bookingCode}
                </p>
                <h4 className="font-display text-lg font-bold text-slate-900">
                  {selectedDetail.eventName}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs text-slate-700">
              <p>
                <strong>Organisasi:</strong> {selectedDetail.organizationName}
              </p>
              <p>
                <strong>Deskripsi Acara:</strong> {selectedDetail.eventDescription}
              </p>
              <p>
                <strong>Penyewa:</strong> {selectedDetail.renterName} ({selectedDetail.renterPhone} · {selectedDetail.renterEmail})
              </p>
              <p>
                <strong>Dokumen Proposal/TOR:</strong>{' '}
                <a
                  href={selectedDetail.documentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#006DB0] underline"
                >
                  <span>Buka Dokumen</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </p>
              <div>
                <p className="font-bold text-slate-900 mb-1">
                  Tanda Tangan Digital &amp; Persetujuan T&amp;C:
                </p>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2">
                  <img
                    src={selectedDetail.signatureDataUrl}
                    alt={`Tanda tangan ${selectedDetail.renterName}`}
                    className="h-24 w-full object-contain"
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => openEditModal(selectedDetail)}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#006DB0] bg-white px-3 text-xs font-semibold text-[#006DB0] hover:bg-sky-50 whitespace-nowrap"
              >
                <CalendarClock className="h-4 w-4" />
                <span>Ubah Jadwal</span>
              </button>
              <button
                type="button"
                onClick={() => handleApproveRequest(selectedDetail)}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>Setujui</span>
              </button>
              <button
                type="button"
                onClick={() => handleUpdateStatus(selectedDetail.id, 'Rejected')}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700 whitespace-nowrap"
              >
                <XCircle className="h-4 w-4" />
                <span>Rejected</span>
              </button>
              <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                <a
                  href={`https://wa.me/${normalizePhoneForWhatsApp(selectedDetail.renterPhone)}?text=${encodeURIComponent(
                    buildAutoResponseMessage(
                      selectedDetail,
                      settings.autoResponseTemplate ||
                        DEFAULT_APPROVED_AUTO_RESPONSE,
                    ),
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 whitespace-nowrap"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>WA Setuju</span>
                </a>
                <a
                  href={`https://wa.me/${normalizePhoneForWhatsApp(selectedDetail.renterPhone)}?text=${encodeURIComponent(
                    buildAutoResponseMessage(
                      selectedDetail,
                      settings.autoResponseRejectedTemplate ||
                        DEFAULT_REJECTED_AUTO_RESPONSE,
                    ),
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 whitespace-nowrap"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>WA Belum Terima</span>
                </a>
                <a
                  href={`https://wa.me/${normalizePhoneForWhatsApp(selectedDetail.renterPhone)}?text=${encodeURIComponent(
                    buildAutoResponseMessage(
                      selectedDetail,
                      settings.autoResponseRescheduleTemplate ||
                        DEFAULT_RESCHEDULE_AUTO_RESPONSE,
                    ),
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 whitespace-nowrap"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>WA Geser Jadwal</span>
                </a>
              </div>
              {(selectedDetail.status === 'Approved' ||
                selectedDetail.status === 'Upcoming' ||
                selectedDetail.status === 'Done') && (
                selectedDetail.googleCalendarHtmlLink ? (
                  <a
                    href={selectedDetail.googleCalendarHtmlLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    <CalendarCheck className="h-4 w-4" />
                    <span>Lihat Event di Google Calendar</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : (
                  <a
                    href={buildGoogleCalendarTemplateUrl(selectedDetail)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#006DB0] bg-sky-50 px-3 text-xs font-semibold text-[#006DB0] hover:bg-sky-100"
                  >
                    <CalendarPlus className="h-4 w-4" />
                    <span>Add to Google Calendar</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah Jadwal Khusus (Sabtu/Minggu/Luar Jam Operasional) */}
      {specialModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="special-modal-title"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-sm"
        >
          <div className="max-h-[92vh] w-full sm:max-w-xl overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3.5">
              <div>
                <p className="text-xs font-semibold text-[#006DB0]">
                  Persetujuan Khusus Pengelola (Otomatis Disetujui &amp; Tampil di Kalender)
                </p>
                <h4
                  id="special-modal-title"
                  className="font-display text-lg sm:text-xl font-bold text-slate-900"
                >
                  Tambah Jadwal Akhir Pekan / Luar Jam Operasional
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSpecialModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSpecialBooking} className="mt-4 space-y-3.5 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nama Organisasi / Komunitas *
                  </label>
                  <input
                    type="text"
                    required
                    value={specialForm.organizationName}
                    onChange={(e) =>
                      setSpecialForm((f) => ({ ...f, organizationName: e.target.value }))
                    }
                    placeholder="Contoh: Komunitas Startup Malang"
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nama Event *
                  </label>
                  <input
                    type="text"
                    required
                    value={specialForm.eventName}
                    onChange={(e) =>
                      setSpecialForm((f) => ({ ...f, eventName: e.target.value }))
                    }
                    placeholder="Contoh: Weekend Design Sprint"
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Tanggal Mulai *
                  </label>
                  <input
                    type="date"
                    required
                    value={specialForm.startDate}
                    onChange={(e) =>
                      setSpecialForm((f) => ({
                        ...f,
                        startDate: e.target.value,
                        endDate: e.target.value > f.endDate ? e.target.value : f.endDate,
                      }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Tanggal Selesai *
                  </label>
                  <input
                    type="date"
                    required
                    min={specialForm.startDate}
                    value={specialForm.endDate}
                    onChange={(e) =>
                      setSpecialForm((f) => ({ ...f, endDate: e.target.value }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Jam Mulai (WIB) *
                  </label>
                  <input
                    type="time"
                    required
                    value={specialForm.startTime}
                    onChange={(e) =>
                      setSpecialForm((f) => ({ ...f, startTime: e.target.value }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Jam Selesai (WIB) *
                  </label>
                  <input
                    type="time"
                    required
                    value={specialForm.endTime}
                    onChange={(e) =>
                      setSpecialForm((f) => ({ ...f, endTime: e.target.value }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Ruangan *
                  </label>
                  <select
                    value={specialForm.room}
                    onChange={(e) => {
                      const nextRoom = e.target.value as RoomType;
                      const nextMax = getMaxBookingCapacity(
                        nextRoom,
                        nextRoom === 'Meeting Room' ? undefined : specialForm.layout,
                      );
                      setSpecialForm((f) => ({
                        ...f,
                        room: nextRoom,
                        participantCount:
                          Number(f.participantCount) > nextMax
                            ? String(nextMax)
                            : f.participantCount,
                      }));
                    }}
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  >
                    <option value="Komunal Area">Komunal Area (Maks. 75 pax)</option>
                    <option value="Meeting Room">Meeting Room (Maks. 10 pax)</option>
                    <option value="All Area">All Area (Maks. 85 pax)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Tipe Event *
                  </label>
                  <select
                    value={specialForm.eventType}
                    onChange={(e) =>
                      setSpecialForm((f) => ({ ...f, eventType: e.target.value as EventType }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  >
                    {['Meetup', 'Workshop', 'Talkshow', 'FGD', 'Conference', 'Hackathon', 'Bootcamp', 'Competition', 'Demo Day', 'Awarding'].map(
                      (t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ),
                    )}
                  </select>
                </div>

                {specialForm.room !== 'Meeting Room' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Layout Komunal Area
                    </label>
                    <select
                      value={specialForm.layout}
                      onChange={(e) => {
                        const nextLayout = e.target.value as LayoutType;
                        const nextMax = getMaxBookingCapacity(
                          specialForm.room,
                          nextLayout,
                        );
                        setSpecialForm((f) => ({
                          ...f,
                          layout: nextLayout,
                          participantCount:
                            Number(f.participantCount) > nextMax
                              ? String(nextMax)
                              : f.participantCount,
                        }));
                      }}
                      className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                    >
                      <option value="Classroom (meja & kursi)">
                        Classroom (meja &amp; kursi) · maks.{' '}
                        {specialForm.room === 'All Area' ? '45' : '35'} pax
                      </option>
                      <option value="U shape (meja & kursi)">
                        U shape (meja &amp; kursi) · maks.{' '}
                        {specialForm.room === 'All Area' ? '30' : '20'} pax
                      </option>
                      <option value="Hanya kursi">
                        Hanya kursi · maks.{' '}
                        {specialForm.room === 'All Area' ? '85' : '75'} pax
                      </option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    PIC GSIH *
                  </label>
                  <select
                    value={specialForm.picGsih}
                    onChange={(e) =>
                      setSpecialForm((f) => ({ ...f, picGsih: e.target.value as PicName }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  >
                    {['Frontdesk', 'Fikri', 'Irfan', 'Arga'].map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Jumlah Peserta (Maks.{' '}
                    {getMaxBookingCapacity(
                      specialForm.room,
                      specialForm.room === 'Meeting Room'
                        ? undefined
                        : specialForm.layout,
                    )}{' '}
                    Pax) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={getMaxBookingCapacity(
                      specialForm.room,
                      specialForm.room === 'Meeting Room'
                        ? undefined
                        : specialForm.layout,
                    )}
                    required
                    value={specialForm.participantCount}
                    onChange={(e) =>
                      setSpecialForm((f) => ({ ...f, participantCount: e.target.value }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nama Penyewa / PIC Acara *
                  </label>
                  <input
                    type="text"
                    required
                    value={specialForm.renterName}
                    onChange={(e) =>
                      setSpecialForm((f) => ({ ...f, renterName: e.target.value }))
                    }
                    placeholder="Nama lengkap"
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    No WhatsApp Penyewa *
                  </label>
                  <input
                    type="tel"
                    required
                    value={specialForm.renterPhone}
                    onChange={(e) =>
                      setSpecialForm((f) => ({ ...f, renterPhone: e.target.value }))
                    }
                    placeholder="0812..."
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>

              {specialError && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 font-medium text-rose-700">
                  {specialError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3.5">
                <button
                  type="button"
                  onClick={() => setSpecialModalOpen(false)}
                  className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingSpecial}
                  className="min-h-[40px] rounded-xl bg-[#006DB0] px-5 text-xs sm:text-sm font-semibold text-white hover:bg-[#00588F] disabled:opacity-60"
                >
                  {savingSpecial ? 'Menyimpan...' : 'Simpan & Tampilkan di Kalender'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Edit & Penyesuaian Jadwal Pengajuan Pengguna */}
      {editingBooking && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-modal-title"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-sm"
        >
          <div className="max-h-[92vh] w-full sm:max-w-2xl overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3.5">
              <div>
                <p className="font-mono text-xs font-semibold text-[#006DB0] tabular-nums">
                  {editingBooking.bookingCode} · {editingBooking.renterName} ({editingBooking.organizationName})
                </p>
                <h4
                  id="edit-modal-title"
                  className="font-display text-lg sm:text-xl font-bold text-slate-900"
                >
                  Sesuaikan &amp; Ubah Jadwal: {editingBooking.eventName}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setEditingBooking(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Tanggal Mulai Baru *
                  </label>
                  <input
                    type="date"
                    required
                    value={editForm.startDate}
                    onChange={(e) =>
                      setEditForm((f) => ({
                        ...f,
                        startDate: e.target.value,
                        endDate: e.target.value > f.endDate ? e.target.value : f.endDate,
                      }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Tanggal Selesai Baru *
                  </label>
                  <input
                    type="date"
                    required
                    min={editForm.startDate}
                    value={editForm.endDate}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, endDate: e.target.value }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Jam Mulai (WIB) *
                  </label>
                  <input
                    type="time"
                    required
                    value={editForm.startTime}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, startTime: e.target.value }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Jam Selesai (WIB) *
                  </label>
                  <input
                    type="time"
                    required
                    value={editForm.endTime}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, endTime: e.target.value }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Ruangan *
                  </label>
                  <select
                    value={editForm.room}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, room: e.target.value as RoomType }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  >
                    <option value="Komunal Area">Komunal Area</option>
                    <option value="Meeting Room">Meeting Room</option>
                    <option value="All Area">All Area</option>
                  </select>
                </div>

                {editForm.room !== 'Meeting Room' && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Layout Komunal Area
                    </label>
                    <select
                      value={editForm.layout}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, layout: e.target.value as LayoutType }))
                      }
                      className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                    >
                      <option value="Classroom (meja & kursi)">Classroom (meja &amp; kursi)</option>
                      <option value="U shape (meja & kursi)">U shape (meja &amp; kursi)</option>
                      <option value="Hanya kursi">Hanya kursi</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    PIC GSIH *
                  </label>
                  <select
                    value={editForm.picGsih}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, picGsih: e.target.value as PicName }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                  >
                    {['Frontdesk', 'Fikri', 'Irfan', 'Arga'].map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Status Persetujuan *
                  </label>
                  <select
                    value={editForm.status}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, status: e.target.value as BookingStatus }))
                    }
                    className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm font-semibold"
                  >
                    {BOOKING_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Helper Ketersediaan Slot di Tanggal Target */}
              {editForm.startDate && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      Cek Slot Tersedia pada {formatIndonesianDate(editForm.startDate)} ({editForm.room})
                    </span>
                    {!getDayOperationalInfo(
                      editForm.startDate,
                      holidays,
                      operationalHolidayOverrides,
                    ).isOperational && (
                      <span className="text-[11px] font-semibold text-amber-700">
                        Hari Libur / Akhir Pekan (Persetujuan Khusus Pengelola)
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                    {HOURLY_TIMELINE_SLOTS.map((slot) => {
                      const slotConflicts = findConflictingBookings(
                        bookings,
                        {
                          room: editForm.room,
                          startDate: editForm.startDate,
                          endDate: editForm.startDate,
                          startTime: slot.start,
                          endTime: slot.end,
                        },
                        editingBooking.id,
                      );
                      const occupied = slotConflicts.length > 0;
                      const isPicked =
                        editForm.startTime <= slot.start && editForm.endTime >= slot.end;

                      return (
                        <button
                          key={slot.start}
                          type="button"
                          disabled={occupied}
                          onClick={() =>
                            setEditForm((f) => ({
                              ...f,
                              startTime: slot.start,
                              endTime: slot.end,
                            }))
                          }
                          title={
                            occupied
                              ? `Dipakai: ${slotConflicts[0].eventName}`
                              : `Pilih jam ${slot.start}–${slot.end} WIB`
                          }
                          className={`rounded-lg border px-2 py-1.5 text-center transition-colors ${
                            occupied
                              ? 'cursor-not-allowed border-slate-200 bg-slate-200/70 text-slate-400'
                              : isPicked
                                ? 'border-[#006DB0] bg-[#006DB0] text-white'
                                : 'border-emerald-200 bg-white text-emerald-900 hover:border-[#006DB0]'
                          }`}
                        >
                          <div className="font-mono text-[11px] font-semibold tabular-nums">
                            {slot.start}–{slot.end}
                          </div>
                          <div className="text-[10px]">
                            {occupied ? 'Penuh' : 'Tersedia'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Catatan Penyesuaian Pengelola (Opsional)
                </label>
                <input
                  type="text"
                  value={editForm.adminNote}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, adminNote: e.target.value }))
                  }
                  placeholder="Contoh: Digeser ke hari Kamis karena slot sebelumnya dipakai hackathon."
                  className="min-h-[40px] w-full rounded-xl border border-slate-300 px-3 text-sm"
                />
              </div>

              {editConflicts.length > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                  <span>
                    Jadwal baru bentrok dengan <strong>{editConflicts[0].eventName}</strong>{' '}
                    ({editConflicts[0].organizationName}) pukul{' '}
                    <span className="font-mono">
                      {editConflicts[0].startTime}–{editConflicts[0].endTime} WIB
                    </span>
                    . Pilih jam atau hari lain yang masih tersedia.
                  </span>
                </div>
              )}

              {editError && (
                <p className="rounded-lg bg-rose-50 px-3 py-2 font-medium text-rose-700">
                  {editError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3.5">
                <button
                  type="button"
                  onClick={() => setEditingBooking(null)}
                  className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit || editConflicts.length > 0}
                  className="min-h-[40px] rounded-xl bg-[#006DB0] px-5 text-xs sm:text-sm font-semibold text-white hover:bg-[#00588F] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {savingEdit ? 'Menyimpan...' : 'Simpan Perubahan Jadwal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal Konfirmasi Penulisan ke Google Sheet Malang */}
      {sheetWriteConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gsheet-write-confirm-title"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div>
                <h4
                  id="gsheet-write-confirm-title"
                  className="font-display text-lg font-bold text-slate-900"
                >
                  Perbarui Isi Sheet Malang?
                </h4>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Tindakan ini akan memperbarui baris yang cocok dan menambahkan pengajuan baru dari website ({bookings.filter((b) => !b.id.startsWith('seed-')).length} data pengajuan) secara satu arah ke tab sheet <strong>Malang</strong>. Sheet/tab lain tidak akan disentuh.
                </p>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600 font-mono break-all">
              Spreadsheet ID: {settings.googleSpreadsheetId || DEFAULT_MALANG_SPREADSHEET_ID}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setSheetWriteConfirmOpen(false)}
                className="min-h-[40px] rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleDirectPushToMalangSheet}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <UploadCloud className="h-4 w-4" />
                <span>Ya, Update Sheet Malang</span>
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
