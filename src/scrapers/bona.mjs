import { isTargetMovie } from '../matcher.mjs';
import { withPage } from '../browser.mjs';
import { fetchIcirenaGetSchedules } from './icirena.mjs';

const BONA_HOME = 'https://h5.bnambyh.com/?wapid=BONA_H5_PROD_S_MPS&cinemaId=51001';

export async function scrapeBona(keywords) {
  return withPage(async (page) => {
    const films = [];

    const onResponse = async (res) => {
      const u = res.url();
      if (!u.startsWith('https://gopgrayesa-api.icirena.ai/sync')) return;
      if (u.includes('method=gop.alipic.icirena.own.film.getHotFilms') || u.includes('method=gop.alipic.icirena.own.film.getSoonFilms')) {
        const json = await res.json().catch(() => null);
        if (Array.isArray(json?.result?.bizValue)) {
          films.push(...json.result.bizValue);
        }
      }
    };

    page.on('response', onResponse);
    try {
      await page.goto(BONA_HOME, { waitUntil: 'domcontentloaded', timeout: 25000 });
      const deadline = Date.now() + 12000;
      while (films.length === 0 && Date.now() < deadline) {
        await page.waitForTimeout(400);
      }
      // 給 getSoonFilms 一點額外時間
      await page.waitForTimeout(1000);
    } finally {
      page.off('response', onResponse);
    }

    if (films.length === 0) {
      throw new Error('博納國際影城未能載入電影清單');
    }

    const dedup = new Map();
    for (const f of films) {
      if (!f?.filmUniqueId) continue;
      if (!isTargetMovie([f.filmName, f.filmEnName, f.filmAnotherName], keywords)) continue;
      dedup.set(f.filmUniqueId, f);
    }

    if (dedup.size === 0) {
      return [];
    }

    const screenings = [];
    for (const film of dedup.values()) {
      const targetUrl = `https://h5.bnambyh.com/showtimes?wapid=BONA_H5_PROD_S_MPS&cinemaId=51001&filmUniqueId=${film.filmUniqueId}&filmId=${film.filmId || ''}`;
      const found = await fetchIcirenaGetSchedules(page, targetUrl, {
        cinema: '博納國際影城（金銀島店）',
        title: film.filmName || film.filmEnName,
        filmUniqueId: film.filmUniqueId,
      });
      screenings.push(...found);
    }
    return screenings;
  });
}
