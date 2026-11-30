import { isTargetMovie } from '../matcher.mjs';

const API_BASE = 'https://www.cyberctm.com/movieapi/movies';
const SITE_BASE = 'https://www.cyberctm.com/cn/movie/movieinfo';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json',
};

function getMacauTodayDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Macau',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export async function scrapeCyberCTM(keywords) {
  const [nowRes, comingRes] = await Promise.all([
    fetch(`${API_BASE}/now?page=1&limit=50`, { headers: HEADERS, signal: AbortSignal.timeout(15000) }),
    fetch(`${API_BASE}/coming-soon?page=1&limit=50`, { headers: HEADERS, signal: AbortSignal.timeout(15000) }),
  ]);

  if (!nowRes.ok) {
    throw new Error(`CyberCTM API HTTP ${nowRes.status}`);
  }
  const nowJson = await nowRes.json();
  const comingJson = comingRes.ok ? await comingRes.json() : { movies: [] };
  const allMovies = [...(nowJson.movies || []), ...(comingJson.movies || [])];

  const today = getMacauTodayDate();
  const screenings = [];

  for (const movie of allMovies) {
    if (!isTargetMovie([movie.title], keywords)) continue;
    const movieUrl = `${SITE_BASE}/${movie._id}`;
    for (const sched of movie.schedules || []) {
      const cinemaName = sched.cinema_name || '未知戲院';
      for (const ver of sched.versions || []) {
        const format = ver.type || '2D';
        for (const timeStr of ver.times || []) {
          if (!timeStr) continue;
          screenings.push({
            cinema: cinemaName,
            title: movie.title,
            date: today,
            time: String(timeStr).trim(),
            format,
            url: movieUrl,
          });
        }
      }
    }
  }

  return screenings;
}
