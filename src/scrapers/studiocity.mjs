import { isTargetMovie } from '../matcher.mjs';
import { extractScreeningBonus } from '../bonus.mjs';

const BOOKING_PAGE_URL = 'https://www.studiocity-macau.com/tc/attractions/cinema-booking';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'zh-Hant,zh-TW;q=0.9',
};

function decodeNuxtData(html) {
  const match = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) {
    throw new Error('新濠影滙頁面找不到 __NUXT_DATA__ 資料');
  }
  const arr = JSON.parse(match[1]);
  const cache = new Map();

  function resolve(v, depth = 0) {
    if (depth > 15) return v;
    if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < arr.length) {
      if (cache.has(v)) return cache.get(v);
      const raw = arr[v];
      if (Array.isArray(raw)) {
        if (['Reactive', 'ShallowReactive', 'Ref'].includes(raw[0])) {
          const resolved = resolve(raw[1], depth + 1);
          cache.set(v, resolved);
          return resolved;
        }
        const out = [];
        cache.set(v, out);
        for (const item of raw) out.push(resolve(item, depth + 1));
        return out;
      }
      if (raw && typeof raw === 'object') {
        const out = {};
        cache.set(v, out);
        for (const [k, val] of Object.entries(raw)) out[k] = resolve(val, depth + 1);
        return out;
      }
      return raw;
    }
    return v;
  }

  return { arr, resolve };
}

export async function scrapeStudioCity(keywords) {
  const res = await fetch(BOOKING_PAGE_URL, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
  if (!res.ok) {
    throw new Error(`新濠影滙頁面 HTTP ${res.status}`);
  }
  const html = await res.text();
  const { arr, resolve } = decodeNuxtData(html);

  const screenings = [];
  const seenSessions = new Set();

  for (let i = 0; i < arr.length; i++) {
    const el = arr[i];
    if (!el || typeof el !== 'object' || Array.isArray(el)) continue;
    if (!('showDateTime' in el && 'film' in el && 'saleStatus' in el)) continue;

    const item = resolve(i);
    if (item.saleStatus !== 'Y') continue;
    const film = item.film || {};
    if (!isTargetMovie([film.name, film.shortName, film.filmNameEn], keywords)) continue;

    const dtMatch = String(item.showDateTime || '').match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})/);
    if (!dtMatch) continue;
    const [, date, time] = dtMatch;
    const dedupKey = `${item.sessionCode || ''}|${film.filmUniqueId || ''}|${date}|${time}`;
    if (seenSessions.has(dedupKey)) continue;
    seenSessions.add(dedupKey);

    const version = film.dimensional || '2D';
    const lang = film.language || '';
    const format = lang ? `${version} ${lang}`.trim() : version;
    const fallbackUrl = film.filmUniqueId
      ? `https://movie.studiocity-macau.com/showtimes?wapid=SC_WEB_PROD_S_MPS&filmUniqueId=${film.filmUniqueId}&lang=zh-TW`
      : BOOKING_PAGE_URL;

    const title = film.name || film.shortName || film.filmNameEn;
    const bonus = extractScreeningBonus({
      title,
      tags: item.specialScheduleFlagList || [],
      notes: [item.filmInfo],
    });
    screenings.push({
      cinema: '影滙戲院（新濠影滙）',
      title,
      date,
      time,
      format,
      hall: item.hallName || '',
      bonus,
      url: item.ticketingUrl || fallbackUrl,
    });
  }

  return screenings;
}
