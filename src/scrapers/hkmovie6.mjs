import vm from 'node:vm';
import { isTargetMovie } from '../matcher.mjs';
import { extractScreeningBonus } from '../bonus.mjs';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'zh-HK,zh-TW;q=0.9',
};

const MACAU_CINEMAS = [
  {
    name: '英皇戲院（澳門葡京人）',
    url: 'https://hkmovie6.com/cinema/a0b15049-42a7-48a7-9607-86c2fa421eb7/%E8%8B%B1%E7%9A%87%E6%88%B2%E9%99%A2_(%E6%BE%B3%E9%96%80%E8%91%A1%E4%BA%AC%E4%BA%BA)',
  },
  {
    name: '銀河影院（澳門銀河）',
    url: 'https://hkmovie6.com/cinema/f0a9990c-bacd-4637-97ae-4848adb1a4a4/%E9%8A%80%E6%B2%B3%E5%BD%B1%E9%99%A2',
  },
  {
    name: 'CGV 影院（星皓廣場）',
    url: 'https://hkmovie6.com/cinema/853f4951-0aaf-4bf7-8149-377a80c7760d/CGV_Cinemas_%E6%BE%B3%E9%96%80%E6%98%9F%E7%9A%93%E5%BB%A3%E5%A0%B4',
  },
  {
    name: '博納國際影城（金銀島店）',
    url: 'https://hkmovie6.com/cinema/f9b04f06-db69-4913-9307-10245e232105/%E5%8D%9A%E7%B4%8D%E5%9C%8B%E9%9A%9B%E5%BD%B1%E5%9F%8E%E6%BE%B3%E9%96%80%E9%87%91%E9%8A%80%E5%B3%B6%E5%BA%97',
  },
];

function parseNuxtData(html) {
  const match = html.match(/<script>window\.__NUXT__=([\s\S]*?)<\/script>/);
  if (!match) {
    throw new Error('HKMovie6 頁面找不到 __NUXT__ 資料');
  }
  const sandbox = { window: {} };
  vm.runInNewContext(`window.__NUXT__=${match[1]}`, sandbox, { timeout: 3000 });
  return sandbox.window.__NUXT__?.data?.[0] || {};
}

function formatMacauDateTime(tsSeconds) {
  const dt = new Date(Number(tsSeconds) * 1000);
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

export async function scrapeHKMovie6(keywords) {
  const screenings = [];
  const errors = [];

  await Promise.all(
    MACAU_CINEMAS.map(async (cinema) => {
      try {
        const res = await fetch(cinema.url, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data = parseNuxtData(await res.text());
        const showList = data.showList || [];

        for (const entry of showList) {
          const movie = entry.movie || {};
          const titles = [movie.name, ...(movie.aliasList || [])];
          if (!isTargetMovie(titles, keywords)) continue;

          const format = (entry.versionsList || []).join(' ') || '2D';
          for (const show of entry.showsList || []) {
            const { date, time } = formatMacauDateTime(show.starttime);
            if (!date || !time) continue;
            screenings.push({
              cinema: cinema.name,
              title: movie.name,
              date,
              time,
              format,
              hall: show.house || '',
              bonus: extractScreeningBonus({
                title: movie.name,
                tags: entry.versionsList || [],
                notes: [entry.note, show.note],
              }),
              url: show.url || cinema.url,
            });
          }
        }
      } catch (err) {
        errors.push(`${cinema.name}: ${err.message}`);
      }
    }),
  );

  if (errors.length === MACAU_CINEMAS.length) {
    throw new Error(`HKMovie6 全部澳門戲院抓取失敗 (${errors.join('; ')})`);
  }

  return screenings;
}
