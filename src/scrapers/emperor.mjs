import { isTargetMovie } from '../matcher.mjs';
import { withPage } from '../browser.mjs';
import { extractScreeningBonus } from '../bonus.mjs';
import { formatMacauDateTime } from './icirena.mjs';

const EMPEROR_HOME = 'https://www.emperorcinemas.com/?wapid=ECML_WEB_PROD_S_MPS&cinemaId=57011';
const MACAU_CINEMA_ID = '57011';

export async function scrapeEmperor(keywords) {
  return withPage(async (page) => {
    const films = [];

    const onHomeResponse = async (res) => {
      const u = res.url();
      if (!u.startsWith('https://gopgrayesa-api.icirena.ai/sync')) return;
      if (
        u.includes('method=gop.alipic.icirena.own.film.showing') ||
        u.includes('method=gop.alipic.icirena.own.film.coming') ||
        u.includes('method=gop.alipic.icirena.own.film.soon') ||
        u.includes('method=gop.alipic.icirena.own.film.specialProgram')
      ) {
        const json = await res.json().catch(() => null);
        if (Array.isArray(json?.result?.bizValue)) {
          films.push(...json.result.bizValue);
        }
      }
    };

    page.on('response', onHomeResponse);
    try {
      await page.goto(EMPEROR_HOME, { waitUntil: 'domcontentloaded', timeout: 25000 });
      const deadline = Date.now() + 12000;
      while (films.length === 0 && Date.now() < deadline) {
        await page.waitForTimeout(400);
      }
      // 一併點擊「即將上映」與「特備節目」頁籤，確保抓到預售及特典／馬拉松場次
      for (const tabText of ['即將上映', '特備節目']) {
        await page.locator(`text=${tabText}`).first().click({ timeout: 1500 }).catch(() => {});
        await page.waitForTimeout(900);
      }
    } finally {
      page.off('response', onHomeResponse);
    }

    if (films.length === 0) {
      throw new Error('英皇戲院未能載入電影清單');
    }

    const matchedMap = new Map();
    for (const f of films) {
      if (!f?.filmUniqueId) continue;
      if (!isTargetMovie([f.filmName, f.filmEnName, f.filmAnotherName], keywords)) continue;
      matchedMap.set(f.filmUniqueId, f);
    }

    if (matchedMap.size === 0) {
      return [];
    }

    const screenings = [];
    for (const film of matchedMap.values()) {
      const targetUrl = `https://www.emperorcinemas.com/showtimes?wapid=ECML_WEB_PROD_S_MPS&filmUniqueId=${film.filmUniqueId}`;
      const collectedSchedules = [];
      let queryConditionEmpty = false;

      const onSchedResponse = async (res) => {
        const u = res.url();
        if (!u.startsWith('https://gopgrayesa-api.icirena.ai/sync')) return;
        if (u.includes('method=gop.alipic.icirena.own.schedule.queryCondition')) {
          const json = await res.json().catch(() => null);
          const dateInfos = json?.result?.bizValue?.showDateInfos;
          if (!Array.isArray(dateInfos) || dateInfos.length === 0) {
            queryConditionEmpty = true;
          }
        }
        if (u.includes('method=gop.alipic.icirena.own.filmschedule.list')) {
          const json = await res.json().catch(() => null);
          if (Array.isArray(json?.result?.bizValue)) {
            collectedSchedules.push(...json.result.bizValue);
          }
        }
      };

      page.on('response', onSchedResponse);
      try {
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
        const deadline = Date.now() + 10000;
        while (collectedSchedules.length === 0 && !queryConditionEmpty && Date.now() < deadline) {
          await page.waitForTimeout(350);
        }
        if (!queryConditionEmpty && collectedSchedules.length > 0) {
          // 嘗試點擊其他日期標籤，蒐集所有預售日期場次
          const dateButtons = page.locator('text=/^(今日|\\d+月\\d+日)/');
          const btnCount = Math.min(await dateButtons.count(), 10);
          for (let i = 1; i < btnCount; i++) {
            const prevLen = collectedSchedules.length;
            await dateButtons.nth(i).click({ timeout: 2000 }).catch(() => {});
            const waitEnd = Date.now() + 3000;
            while (collectedSchedules.length === prevLen && Date.now() < waitEnd) {
              await page.waitForTimeout(250);
            }
          }
        }
      } finally {
        page.off('response', onSchedResponse);
      }

      const seenSchedIds = new Set();
      for (const cinemaBlock of collectedSchedules) {
        if (String(cinemaBlock?.cinemaInfo?.cinemaLinkId) !== MACAU_CINEMA_ID) continue;
        for (const sched of cinemaBlock.schedules || []) {
          if (sched.scheduleId && seenSchedIds.has(sched.scheduleId)) continue;
          if (sched.scheduleId) seenSchedIds.add(sched.scheduleId);

          const { date, time } = formatMacauDateTime(sched.showTime);
          if (!date || !time) continue;
          const ver = sched.filmTheatreName || sched.filmVersion || sched.realDimensionalName || '2D';
          const lang = sched.filmLang || '';
          const format = lang ? `${ver} ${lang}`.trim() : ver;
          const title = film.filmName || film.filmEnName;
          const bonus = extractScreeningBonus({
            title,
            tags: [...(sched.scheduleTagList || []), ...(sched.privilegeTags || [])],
            notes: [sched.hallInformation, film.filmNews],
          });
          screenings.push({
            cinema: '英皇戲院（澳門葡京人）',
            title,
            date,
            time,
            format,
            hall: sched.hallName || '',
            bonus,
            url: targetUrl,
          });
        }
      }
    }

    return screenings;
  });
}
