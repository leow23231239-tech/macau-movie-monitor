import fs from 'node:fs';
import path from 'node:path';
import { canonicalizeCinema, canonicalizeFormat, canonicalizeMovieTitle } from './matcher.mjs';

export function createEmptyState() {
  return {
    version: 1,
    lastRunAt: null,
    cinemas: {},
    sourceHealth: {},
  };
}

export function loadState(filePath) {
  if (!fs.existsSync(filePath)) {
    return createEmptyState();
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return {
      version: 1,
      lastRunAt: parsed.lastRunAt || null,
      cinemas: parsed.cinemas || {},
      sourceHealth: parsed.sourceHealth || {},
    };
  } catch {
    return createEmptyState();
  }
}

export function saveState(filePath, state) {
  state.lastRunAt = new Date().toISOString();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

export function makeSessionKey({ date, time, format }) {
  const d = String(date || '未知日期').trim();
  const t = String(time || '未知時間').trim();
  const f = canonicalizeFormat(format);
  return `${d}|${t}|${f}`;
}

/**
 * 比對本次掃描結果與歷史 state，找出：
 * 1. 全新開賣的戲院（或該電影首次在該戲院出現可購票場次）
 * 2. 同一戲院新增的日期或新版本/新場次（如補上 MX4D / 4DX）
 * 3. 更新各來源連續失敗次數並判斷是否達到異常警告閾值
 */
export function processScanResults(state, sourceResults, { errorThreshold = 6, now = new Date().toISOString() } = {}) {
  const newAlertsByCinema = new Map();
  const errorAlerts = [];

  for (const result of sourceResults) {
    const health = state.sourceHealth[result.sourceId] || {
      sourceName: result.sourceName,
      consecutiveFailures: 0,
      lastError: null,
      lastSuccessAt: null,
      alerted: false,
    };
    health.sourceName = result.sourceName;

    if (!result.ok) {
      health.consecutiveFailures += 1;
      health.lastError = result.error;
      if (health.consecutiveFailures >= errorThreshold && !health.alerted) {
        health.alerted = true;
        errorAlerts.push({
          sourceId: result.sourceId,
          sourceName: result.sourceName,
          consecutiveFailures: health.consecutiveFailures,
          error: result.error,
        });
      }
      state.sourceHealth[result.sourceId] = health;
      continue;
    }

    // 成功
    health.consecutiveFailures = 0;
    health.lastError = null;
    health.lastSuccessAt = now;
    health.alerted = false;
    state.sourceHealth[result.sourceId] = health;

    for (const item of result.screenings) {
      const { cinemaId, cinemaName } = canonicalizeCinema(item.cinema);
      const canonFormat = canonicalizeFormat(item.format);
      const movieKey = `${cinemaId}::${canonicalizeMovieTitle(item.title)}`;
      const existing = state.cinemas[movieKey];
      const isBrandNewCinema = !existing;

      const record = existing || {
        cinemaId,
        cinemaName,
        title: item.title,
        url: item.url,
        firstSeenAt: now,
        lastSeenAt: now,
        datesSeen: [],
        formatsSeen: [],
        sessions: {},
      };

      record.lastSeenAt = now;
      if (item.url && !record.url) {
        record.url = item.url;
      }

      const sessionKey = makeSessionKey(item);
      if (record.sessions[sessionKey]) {
        state.cinemas[movieKey] = record;
        continue;
      }

      // 標記新場次
      record.sessions[sessionKey] = {
        date: item.date || '未知日期',
        time: item.time || '未知時間',
        format: item.format || canonFormat,
        canonicalFormat: canonFormat,
        hall: item.hall || '',
        url: item.url || '',
        source: result.sourceName,
        discoveredAt: now,
      };

      const isNewDate = Boolean(item.date && !record.datesSeen.includes(item.date));
      const isNewFormat = Boolean(canonFormat && !record.formatsSeen.includes(canonFormat));
      if (isNewDate) record.datesSeen.push(item.date);
      if (isNewFormat) record.formatsSeen.push(canonFormat);

      state.cinemas[movieKey] = record;

      // 若是已知戲院，只有出現「新日期」或「新版本 (如 MX4D/4DX/IMAX)」才再次提醒，避免重複洗版
      if (!isBrandNewCinema && !isNewDate && !isNewFormat) {
        continue;
      }

      let alertGroup = newAlertsByCinema.get(movieKey);
      if (!alertGroup) {
        alertGroup = {
          cinemaId,
          cinemaName,
          title: record.title,
          url: item.url || record.url,
          hasSpecialFormatUrl: false,
          isBrandNewCinema,
          hasNewDate: false,
          hasNewFormat: false,
          newFormats: new Set(),
          newDates: new Set(),
          sessions: [],
        };
        newAlertsByCinema.set(movieKey, alertGroup);
      }
      const isSpecialFmt = /MX4D|4DX|IMAX|Dolby/i.test(canonFormat);
      if (item.url && isSpecialFmt && !alertGroup.hasSpecialFormatUrl) {
        alertGroup.url = item.url;
        alertGroup.hasSpecialFormatUrl = true;
      }
      if (!isBrandNewCinema && isNewDate) alertGroup.hasNewDate = true;
      if (!isBrandNewCinema && isNewFormat) alertGroup.hasNewFormat = true;
      alertGroup.newFormats.add(item.format || canonFormat);
      if (item.date) alertGroup.newDates.add(item.date);
      alertGroup.sessions.push({
        date: item.date,
        time: item.time,
        format: item.format || canonFormat,
        hall: item.hall || '',
        url: item.url || record.url,
        source: result.sourceName,
      });
    }
  }

  return {
    ticketAlerts: [...newAlertsByCinema.values()].map((g) => ({
      ...g,
      newFormats: [...g.newFormats],
      newDates: [...g.newDates],
    })),
    errorAlerts,
  };
}
