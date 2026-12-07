import { isTargetMovie } from '../matcher.mjs';
import { withPage } from '../browser.mjs';
import { fetchIcirenaGetSchedules } from './icirena.mjs';

const CITYLINE_API = 'https://www.galaxymacau.com/api/cityline';
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json',
};

export async function scrapeGalaxy(keywords) {
  const res = await fetch(CITYLINE_API, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
  if (!res.ok) {
    throw new Error(`銀河影院 API HTTP ${res.status}`);
  }
  const json = await res.json();
  const items = (json.data || []).filter((entry) => entry?.attributes?.langcode === 'zh-hant');

  const matchedMap = new Map();
  for (const entry of items) {
    const attr = entry.attributes || {};
    if (!attr.path) continue;
    if (!isTargetMovie([attr.filmName, attr.filmAnotherName, attr.filmNameEn], keywords)) continue;
    const key = attr.filmUniqueId || attr.filmLinkId || entry.id;
    if (!matchedMap.has(key)) {
      matchedMap.set(key, entry);
    }
  }
  const matched = [...matchedMap.values()];

  if (matched.length === 0) {
    return [];
  }

  const screenings = [];
  await withPage(async (page) => {
    for (const entry of matched) {
      const attr = entry.attributes;
      const targetUrl = attr.path;
      if (!targetUrl) continue;
      let highlight = '';
      try {
        highlight = JSON.parse(attr.extension || '{}')?.highlight || '';
      } catch {}
      const found = await fetchIcirenaGetSchedules(page, targetUrl, {
        cinema: '銀河影院（澳門銀河）',
        title: attr.filmName || attr.filmAnotherName,
        filmUniqueId: attr.filmUniqueId,
        extraNotes: highlight ? [highlight] : [],
      });
      screenings.push(...found);
    }
  });

  return screenings;
}
