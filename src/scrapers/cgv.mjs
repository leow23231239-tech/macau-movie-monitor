import { isTargetMovie } from '../matcher.mjs';
import { extractScreeningBonus } from '../bonus.mjs';

const BASE_URL = 'https://cgv.com.mo';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'zh-HK,zh-TW;q=0.9,en;q=0.8',
};

function extractNextFPushText(html) {
  const matches = [...html.matchAll(/self\.__next_f\.push\(\[\d+,"((?:\\.|[^"\\])*)"\]\)/g)];
  if (matches.length === 0) {
    throw new Error('CGV 頁面未包含 Next.js 資料負載');
  }
  return matches
    .map((m) => {
      try {
        return JSON.parse(`"${m[1]}"`);
      } catch {
        return m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      }
    })
    .join('');
}

function extractBalancedJsonArray(text, keyName) {
  const needle = `"${keyName}":[`;
  const idx = text.indexOf(needle);
  if (idx === -1) return null;
  const start = idx + needle.length - 1;
  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\') {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        return JSON.parse(text.slice(start, i + 1));
      }
    }
  }
  return null;
}

function formatMacauDateTime(isoString) {
  const dt = new Date(isoString);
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

export function extractCGVScreeningsForMovie(movie, shows = [], houses = [], movieUrl = `${BASE_URL}/zh/movies/${movie.id}`) {
  const houseMap = new Map(houses.map((h) => [h.id, h.name]));
  const targetMovieId = Number(movie.id);
  const screenings = [];

  for (const show of shows) {
    const showMovieId = Number(show.movie?.id ?? show.movieId);
    const showParentId = Number(show.movie?.parent?.id);
    if (showMovieId !== targetMovieId && showParentId !== targetMovieId) continue;
    if (!show.published || show.hold) continue;
    if (typeof show.avaliable === 'number' && show.avaliable <= 0) continue;

    const { date, time } = formatMacauDateTime(show.time || show.date);
    if (!date || !time) continue;

    const attrName = typeof show.movie?.attr1 === 'object' ? show.movie?.attr1?.name : '';
    const attrFormat = attrName || (Array.isArray(movie.tags) ? movie.tags.find((t) => /4DX|2D|3D|IMAX|SphereX/i.test(t)) : '') || '2D';
    const dialect = show.movie?.dialect || '';
    const format = dialect ? `${attrFormat} ${dialect}`.trim() : attrFormat;
    const hall = houseMap.get(show.house?.id) || '';

    const title = movie.title || movie.name;
    const bonus = extractScreeningBonus({
      title,
      tags: [...(movie.tags || []), ...(show.tags || []), ...(show.manualTags || [])],
      notes: [movie.note, movie.remarks, show.note, show.movie?.note],
    });
    screenings.push({
      cinema: 'CGV 影院（星皓廣場）',
      title,
      date,
      time,
      format,
      hall,
      bonus,
      url: movieUrl,
    });
  }

  return screenings;
}

export async function scrapeCGV(keywords) {
  const res = await fetch(`${BASE_URL}/zh`, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
  if (!res.ok) {
    throw new Error(`CGV 首頁 HTTP ${res.status}`);
  }
  const html = await res.text();
  const payloadText = extractNextFPushText(html);
  const ticketing = extractBalancedJsonArray(payloadText, 'ticketing') || [];
  const upcoming = extractBalancedJsonArray(payloadText, 'upcoming') || [];
  const movies = extractBalancedJsonArray(payloadText, 'movies') || [];
  const homeShows = extractBalancedJsonArray(payloadText, 'shows') || [];
  const homeHouses = extractBalancedJsonArray(payloadText, 'houses') || [];
  const allMoviesMap = new Map();
  for (const m of [...ticketing, ...upcoming, ...movies]) {
    if (m && m.id && !allMoviesMap.has(m.id)) {
      allMoviesMap.set(m.id, m);
    }
  }
  if (allMoviesMap.size === 0) {
    throw new Error('CGV 首頁無法解析電影列表');
  }

  const matched = [...allMoviesMap.values()].filter((m) => {
    let zhName = '';
    let enName = '';
    try {
      const langObj = typeof m.name_lang === 'string' ? JSON.parse(m.name_lang) : m.name_lang;
      zhName = langObj?.zh_hk || '';
      enName = langObj?.en || '';
    } catch {}
    return isTargetMovie([m.name, m.title, zhName, enName], keywords);
  });

  const screenings = [];
  for (const movie of matched) {
    const movieUrl = `${BASE_URL}/zh/movies/${movie.id}`;
    const detailRes = await fetch(movieUrl, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
    if (!detailRes.ok) {
      throw new Error(`CGV 電影詳情頁 (${movie.id}) HTTP ${detailRes.status}`);
    }
    const detailPayload = extractNextFPushText(await detailRes.text());
    const detailShows = extractBalancedJsonArray(detailPayload, 'shows');
    const detailHouses = extractBalancedJsonArray(detailPayload, 'houses');
    const shows = detailShows?.length ? detailShows : homeShows;
    const houses = detailHouses?.length ? detailHouses : homeHouses;

    screenings.push(...extractCGVScreeningsForMovie(movie, shows, houses, movieUrl));
  }

  return screenings;
}
