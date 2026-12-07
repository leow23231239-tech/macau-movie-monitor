import { extractScreeningBonus } from '../bonus.mjs';

export function formatMacauDateTime(tsMs) {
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

/**
 * 解析 icirena `gop.alipic.icirena.own.schedule.getSchedules` 回傳結構
 */
export function extractFromGetSchedules(bizValue, { cinema, title, url, filmUniqueId, extraNotes = [] }) {
  const screenings = [];
  const films = bizValue?.films || [];
  for (const film of films) {
    if (filmUniqueId && film.filmUniqueId && film.filmUniqueId !== filmUniqueId) {
      continue;
    }
    for (const dateEntry of film.dates || []) {
      for (const sched of dateEntry.schedules || []) {
        if (filmUniqueId && sched.filmUniqueId && sched.filmUniqueId !== filmUniqueId) {
          continue;
        }
        const { date, time } = formatMacauDateTime(sched.showTime || dateEntry.date);
        if (!date || !time) continue;
        const version = sched.filmVersion || sched.realDimensionalName || '2D';
        const lang = sched.filmLang || film.filmLang || '';
        const format = lang ? `${version} ${lang}`.trim() : version;
        const bonus = extractScreeningBonus({
          title,
          tags: [...(sched.scheduleTagList || []), ...(sched.privilegeTags || [])],
          notes: [sched.hallInformation, ...extraNotes],
        });
        screenings.push({
          cinema,
          title,
          date,
          time,
          format,
          hall: sched.hallName || sched.hallInformation || '',
          bonus,
          url,
        });
      }
    }
  }
  return screenings;
}

/**
 * 在 Playwright 頁面開啟 icirena 場次頁並攔截 `schedule.getSchedules`
 */
export async function fetchIcirenaGetSchedules(page, targetUrl, { cinema, title, filmUniqueId, extraNotes = [] }) {
  let schedulePayload = null;

  const onResponse = async (res) => {
    const u = res.url();
    if (!u.startsWith('https://gopgrayesa-api.icirena.ai/sync')) return;
    if (u.includes('method=gop.alipic.icirena.own.schedule.getSchedules')) {
      const json = await res.json().catch(() => null);
      if (json?.result?.bizValue) {
        schedulePayload = json.result.bizValue;
      }
    }
  };

  page.on('response', onResponse);
  try {
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
    const deadline = Date.now() + 12000;
    while (!schedulePayload && Date.now() < deadline) {
      await page.waitForTimeout(400);
    }
  } finally {
    page.off('response', onResponse);
  }

  if (!schedulePayload) return [];
  return extractFromGetSchedules(schedulePayload, { cinema, title, url: targetUrl, filmUniqueId, extraNotes });
}
