import { isTargetMovie } from '../matcher.mjs';

const API_URL = 'https://www.cinematheque-passion.mo/api/v1/web/movies/now-and-presale';
const SITE_URL = 'https://www.cinematheque-passion.mo/';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'zh-Hant,zh-TW;q=0.9',
};

function formatMacauDateTime(tsMs) {
  const dt = new Date(Number(tsMs));
  if (Number.isNaN(dt.getTime())) return { date: '', time: '' };
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Macau',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dt);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return {
    date: `${map.year}-${map.month}-${map.day}`,
    time: `${map.hour}:${map.minute}`,
  };
}

export async function scrapePassion(keywords) {
  const screenings = [];
  let page = 1;
  const limit = 50;

  while (true) {
    const res = await fetch(`${API_URL}?page=${page}&limit=${limit}`, {
      headers: HEADERS,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(`戀愛・電影館 API HTTP ${res.status}`);
    }
    const json = await res.json();
    if (json.code !== 0 || !json.data) {
      throw new Error(`戀愛・電影館 API 錯誤: ${json.message || 'unknown'}`);
    }

    const items = json.data.items || [];
    for (const item of items) {
      if (item.publishStatus !== 1 || item.cancelStatus !== 0 || item.saleStatus !== 0) continue;
      if (typeof item.remainingStock === 'number' && item.remainingStock <= 0) continue;
      if (!isTargetMovie([item.movieTitle], keywords)) continue;

      const { date, time } = formatMacauDateTime(item.startTime || item.showDate);
      if (!date || !time) continue;

      screenings.push({
        cinema: '戀愛・電影館',
        title: item.movieTitle,
        date,
        time,
        format: item.currentI18n?.customScreeningType || '2D',
        url: `${SITE_URL}#/programme/movie/detail?id=${item.movieId}`,
      });
    }

    const total = json.data.total || items.length;
    if (page * limit >= total || items.length === 0) break;
    page += 1;
  }

  return screenings;
}
