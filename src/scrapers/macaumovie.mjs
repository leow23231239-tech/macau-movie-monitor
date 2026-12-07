import { isTargetMovie } from '../matcher.mjs';
import { extractScreeningBonus } from '../bonus.mjs';

const BASE_URL = 'https://www.macaumovie.com';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'zh-TW,zh-HK;q=0.9,zh;q=0.8',
};

function parseInertiaPage(html) {
  const match = html.match(/data-page="([^"]+)"/);
  if (!match) {
    throw new Error('MacauMovie 頁面找不到 data-page 資料');
  }
  const decoded = match[1]
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
  return JSON.parse(decoded);
}

function extractScreeningsFromMovie(movie, movieUrl) {
  const title = movie?.attributes?.title || '';
  const cinemas = movie?.relationships?.cinemas || [];
  const results = [];

  for (const cinema of cinemas) {
    const cinemaName = cinema?.attributes?.name || '未知戲院';
    const schedules = cinema?.attributes?.schedules || [];
    for (const sched of schedules) {
      const format = sched?.type || '2D';
      const slots = sched?.time_slots || [];
      for (const slot of slots) {
        if (!slot?.date || !slot?.value) continue;
        results.push({
          cinema: cinemaName,
          title,
          date: slot.date,
          time: slot.value,
          format,
          bonus: extractScreeningBonus({ title, tags: [format] }),
          url: movieUrl,
        });
      }
    }
  }
  return results;
}

export async function scrapeMacauMovie(keywords) {
  const [homeRes, upcomingRes] = await Promise.all([
    fetch(`${BASE_URL}/tc`, { headers: HEADERS, signal: AbortSignal.timeout(15000) }),
    fetch(`${BASE_URL}/tc/upcoming`, { headers: HEADERS, signal: AbortSignal.timeout(15000) }),
  ]);

  if (!homeRes.ok) {
    throw new Error(`MacauMovie 首頁 HTTP ${homeRes.status}`);
  }
  const homeData = parseInertiaPage(await homeRes.text());
  const showingMovies = homeData?.props?.movies || [];

  let upcomingMovies = [];
  if (upcomingRes.ok) {
    const upcomingData = parseInertiaPage(await upcomingRes.text());
    upcomingMovies = upcomingData?.props?.movies || [];
  }

  const candidateMap = new Map();
  for (const m of [...showingMovies, ...upcomingMovies]) {
    const title = m?.attributes?.title;
    const orig = m?.attributes?.original_title;
    if (isTargetMovie([title, orig], keywords)) {
      candidateMap.set(m.id, m);
    }
  }

  const screenings = [];
  for (const [movieId, baseMovie] of candidateMap.entries()) {
    const movieUrl = `${BASE_URL}/tc/movies/${movieId}`;
    // 抓取電影詳情頁以取得未來所有預售日期（首頁通常只帶當日場次）
    try {
      const detailRes = await fetch(movieUrl, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
      if (detailRes.ok) {
        const detailData = parseInertiaPage(await detailRes.text());
        const detailMovie = detailData?.props?.movie || baseMovie;
        screenings.push(...extractScreeningsFromMovie(detailMovie, movieUrl));
        continue;
      }
    } catch {
      // 若詳情頁失敗，退回使用首頁已抓到的資料
    }
    screenings.push(...extractScreeningsFromMovie(baseMovie, movieUrl));
  }

  return screenings;
}
