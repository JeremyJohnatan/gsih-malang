/**
 * sheet-sync.gs — Sinkronisasi SATU ARAH: Google Sheet -> Website (GSIH Malang)
 *
 * Google Sheets tidak menyediakan webhook bawaan untuk perubahan pada sheet,
 * sehingga script ini dipasang DI DALAM spreadsheet (Extensions > Apps Script)
 * dan memakai trigger onEdit/onChange + trigger time-driven untuk mengirim
 * ulang isi tab "Malang" ke endpoint /api/sheet-hook pada aplikasi.
 *
 * Cara pasang: lihat docs/sheet-to-app-sync.md
 *
 * PENTING: script ini HANYA membaca dan mengirim data ke aplikasi.
 * Script webhook doPost (website -> sheet) tetap berjalan terpisah, tidak diubah.
 */

var TARGET_SHEET_NAME = 'Malang';

// Ganti dengan URL deployment aplikasi, mis. https://gsih-malang.vercel.app/api/sheet-hook
var APP_HOOK_URL = 'https://GANTI-URL-DEPLOYMENT/api/sheet-hook';

// Harus sama persis dengan SHEET_HOOK_SECRET di environment variable server.
var HOOK_SECRET = 'GANTI-DENGAN-SECRET-YANG-SAMA';

var DIRTY_KEY = 'SYNC_DIRTY';
var DEBOUNCE_KEY = 'LAST_SYNC_TS';
var DEBOUNCE_SECONDS = 15; // edit berikutnya dalam 15 detik pertama ditangani trigger 1 menit

/** Dipanggil otomatis saat ada edit sel. Hanya bereaksi pada tab Malang. */
function onEdit(e) {
  if (e && e.range && String(e.range.getSheet().getName()) !== TARGET_SHEET_NAME) return;
  scheduleSync_();
}

/** Dipanggil otomatis saat struktur berubah (baris/kolom dihapus, sheet dibuat, dll). */
function onChange(e) {
  scheduleSync_();
}

/**
 * Tandai ada perubahan belum terkirim. Jika sudah lebih dari DEBOUNCE_SECONDS
 * sejak sinkron terakhir, kirim SEGERA (terasa realtime); jika baru saja
 * terkirim, cukup tandai dirty dan biarkan trigger 1 menit yang mengirim
 * (menghindari spam saat satu sesi edit beruntun).
 */
function scheduleSync_() {
  PropertiesService.getScriptProperties().setProperty(DIRTY_KEY, '1');
  var cache = CacheService.getScriptCache();
  if (cache.get(DEBOUNCE_KEY)) return;
  cache.put(DEBOUNCE_KEY, String(Date.now()), DEBOUNCE_SECONDS);
  sendEventsToApp_();
}

/**
 * Dipanggil oleh trigger time-driven setiap 1 menit (dibuat via installTrigger()).
 * Mengirim ulang seluruh isi tab Malang ke aplikasi bila ada perubahan tertunda.
 */
function syncIfDirty() {
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty(DIRTY_KEY) !== '1') return;
  if (sendEventsToApp_()) {
    props.deleteProperty(DIRTY_KEY);
    CacheService.getScriptCache().remove(DEBOUNCE_KEY);
  }
}

/** Kirim seluruh isi tab Malang ke aplikasi. Mengembalikan true jika sukses (HTTP 200). */
function sendEventsToApp_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return false; // hindari eksekusi bersamaan
  try {
    var events = readMalangEvents_();
    var res = UrlFetchApp.fetch(APP_HOOK_URL, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-sheet-hook-secret': HOOK_SECRET },
      payload: JSON.stringify({ events: events }),
      muteHttpExceptions: true,
    });
    if (res.getResponseCode() === 200) return true;
    Logger.log('sheet-sync gagal: HTTP %s - %s', res.getResponseCode(), res.getContentText());
    return false;
  } catch (err) {
    Logger.log('sheet-sync error: %s', err);
    return false;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Jalankan SEKALI setelah script dipasang (pilih fungsi ini di editor lalu klik Run).
 * Membuat trigger time-driven yang menjalankan syncIfDirty setiap 1 menit.
 */
function installTrigger() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'syncIfDirty') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger('syncIfDirty').timeBased().everyMinutes(1).create();
  Logger.log('Trigger syncIfDirty aktif setiap 1 menit.');
}

/** Baca seluruh tab Malang dan ubah menjadi array objek yang sama dengan ParsedMalangSheetRow di aplikasi. */
function readMalangEvents_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = null;
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (String(sheets[i].getName() || '').trim().toLowerCase() === TARGET_SHEET_NAME.toLowerCase()) {
      sheet = sheets[i];
      break;
    }
  }
  if (!sheet) throw new Error('Tab ' + TARGET_SHEET_NAME + ' tidak ditemukan.');

  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), 26);
  if (lastRow < 2) return [];

  var grid = sheet.getRange(1, 1, lastRow, lastCol).getValues();

  // Cari baris header (wajib berisi "event name" dan "date start").
  var headerRowIdx = 0;
  for (var h = 0; h < Math.min(grid.length, 10); h++) {
    var map = buildHeaderMap_(grid[h]);
    if (map['event name'] !== undefined && map['date start'] !== undefined) {
      headerRowIdx = h;
      break;
    }
  }
  var headers = buildHeaderMap_(grid[headerRowIdx]);

  var events = [];
  for (var r = headerRowIdx + 1; r < grid.length; r++) {
    var row = grid[r];
    var eventName = cell_(row, headers, 'event name');
    var startDate = toIsoDate_(cell_(row, headers, 'date start'));
    if (!eventName || !startDate) continue;

    var place = cell_(row, headers, 'place');
    var space = cell_(row, headers, 'space');
    var placeLower = place.toLowerCase();
    var isExternal =
      placeLower.indexOf('external') >= 0 ||
      (placeLower !== '' && placeLower.indexOf('malang') < 0 && placeLower.indexOf('gsih') < 0) ||
      space.toLowerCase().indexOf('external') >= 0;
    if (isExternal) continue; // baris eksternal tidak ikut disinkronkan

    var endDate = toIsoDate_(cell_(row, headers, 'date end')) || startDate;
    if (endDate < startDate) endDate = startDate;
    var startTime = toHHmm_(cell_(row, headers, 'time start (wib)') || cell_(row, headers, 'time start')) || '09:00';
    var endTime = toHHmm_(cell_(row, headers, 'time end (wib)') || cell_(row, headers, 'time end')) || '17:00';
    if (endTime <= startTime) endTime = '17:00';

    events.push({
      rowNumber: r + 1,
      bookingCode: cell_(row, headers, 'booking code') || cell_(row, headers, 'kode booking') || undefined,
      startDate: startDate,
      endDate: endDate,
      eventName: eventName,
      eventDescription: cellByAliases_(row, headers, ['short description (1 paragraph)', 'short description', 'deskripsi event', 'event description', 'description']) || undefined,
      addToCalendar: ['true', 'yes'].indexOf(cell_(row, headers, 'add to calendar').toLowerCase()) >= 0,
      status: cell_(row, headers, 'status') || 'Done',
      eventType: cell_(row, headers, 'type of event') || 'Workshop',
      owning: cell_(row, headers, 'owning') || 'Collab',
      place: place || 'GSIH Malang',
      space: space || 'Communal Area',
      targetParticipant: Number(String(cell_(row, headers, 'target participant')).replace(/\D/g, '')) || 20,
      participantType: cellByAliases_(row, headers, ['jenis peserta', 'participant type', 'target audience']) || undefined,
      startTime: startTime,
      endTime: endTime,
      organizer: cell_(row, headers, 'organizer') || 'Mitra GSIH Malang',
      picGsih: cell_(row, headers, 'pic gsih') || 'Frontdesk',
      renterName: cell_(row, headers, 'name pic partner') || 'PIC Partner',
      renterPhone: cell_(row, headers, 'phone pic partner') || '-',
      renterEmail: cell_(row, headers, 'email pic partner') || 'partner@garudaspark.id',
      documentUrl: cellByAliases_(row, headers, ['document/tor link', 'document / tor link', 'document/tor', 'tor link', 'document link', 'link proposal/tor', 'dokumen kegiatan (link proposal/tor)', 'dokumen kegiatan', 'proposal/tor']) || undefined,
    });
  }
  return events;
}

function buildHeaderMap_(headerRow) {
  var map = {};
  for (var c = 0; c < headerRow.length; c++) {
    var key = String(headerRow[c] || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (key && map[key] === undefined) map[key] = c;
  }
  return map;
}

function cell_(row, headers, name) {
  var idx = headers[name];
  if (idx === undefined || idx >= row.length) return '';
  return String(row[idx] == null ? '' : row[idx]).trim();
}

function cellByAliases_(row, headers, aliases) {
  for (var i = 0; i < aliases.length; i++) {
    var v = cell_(row, headers, aliases[i]);
    if (v) return v;
  }
  return '';
}

/** Ubah sel tanggal (bisa objek Date dari getValues() atau teks) menjadi YYYY-MM-DD. */
function toIsoDate_(raw) {
  if (!raw) return '';
  if (raw instanceof Date) {
    return Utilities.formatDate(raw, 'Asia/Jakarta', 'yyyy-MM-dd');
  }
  var s = String(raw).trim();
  var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return m[1] + '-' + pad2_(m[2]) + '-' + pad2_(m[3]);
  // format seperti 8-Aug-2026 / 8 Aug 2026
  var months = { jan: 1, january: 1, januari: 1, feb: 2, february: 2, februari: 2, mar: 3, march: 3, maret: 3, apr: 4, april: 4, may: 5, mei: 5, jun: 6, june: 6, juni: 6, jul: 7, july: 7, juli: 7, aug: 8, august: 8, agustus: 8, agt: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, okt: 10, oktober: 10, nov: 11, november: 11, dec: 12, december: 12, des: 12, desember: 12 };
  var dmy = s.match(/^(\d{1,2})[\s\-/]+([a-zA-Z]+)[\s\-/,]+(\d{4})$/);
  if (dmy && months[dmy[2].toLowerCase()]) {
    return dmy[3] + '-' + pad2_(String(months[dmy[2].toLowerCase()])) + '-' + pad2_(dmy[1]);
  }
  return '';
}

/** Ubah sel jam (objek Date atau teks) menjadi HH:mm. */
function toHHmm_(raw) {
  if (!raw) return '';
  if (raw instanceof Date) {
    return Utilities.formatDate(raw, 'Asia/Jakarta', 'HH:mm');
  }
  var s = String(raw).trim();
  var m = s.match(/^(\d{1,2}):(\d{2})/);
  if (m) return pad2_(m[1]) + ':' + m[2];
  return '';
}

function pad2_(v) {
  return ('0' + v).slice(-2);
}
