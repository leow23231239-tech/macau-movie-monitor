import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalizeCinema, canonicalizeMovieTitle, isTargetMovie, normalizeText } from '../src/matcher.mjs';
import { createEmptyState, processScanResults } from '../src/state.mjs';
import { buildBarkPayload, normalizeBarkEndpoint } from '../src/bark.mjs';
import { extractCGVScreeningsForMovie } from '../src/scrapers/cgv.mjs';

test('matcher handles Traditional, Simplified, English, and punctuation variants', () => {
  const keywords = ['少女與戰車', '少女与战车', 'Girls und Panzer', 'Girls & Panzer'];
  assert.equal(isTargetMovie('《少女與戰車 最終章～第5話～》', keywords), true);
  assert.equal(isTargetMovie('少女与战车最终章 第5话', keywords), true);
  assert.equal(isTargetMovie('GIRLS UND PANZER DAS FINALE PART 5', keywords), true);
  assert.equal(isTargetMovie('Girls & Panzer Finale', keywords), true);
  assert.equal(isTargetMovie('魔法師的秘密王國', keywords), false);
});

test('canonicalizeCinema merges official and aggregator cinema names', () => {
  assert.equal(canonicalizeCinema('英皇戲院 (澳門葡京人)').cinemaId, 'emperor_lisboeta');
  assert.equal(canonicalizeCinema('英皇戲院(葡京人)').cinemaId, 'emperor_lisboeta');
  assert.equal(canonicalizeCinema('銀河影院').cinemaId, 'galaxy');
  assert.equal(canonicalizeCinema('影滙戲院').cinemaId, 'studiocity');
  assert.equal(canonicalizeCinema('CGV Cinemas 澳門星皓廣場').cinemaId, 'cgv_nova');
  assert.equal(canonicalizeCinema('博納國際影城（金銀島店）').cinemaId, 'bona_yoho');
  assert.equal(canonicalizeCinema('永樂').cinemaId, 'alegria');
});

test('state deduplicates identical sessions and detects new dates or formats', () => {
  const state = createEmptyState();
  const res1 = processScanResults(state, [
    {
      sourceId: 'emperor',
      sourceName: '英皇戲院官網',
      ok: true,
      screenings: [
        {
          cinema: '英皇戲院（澳門葡京人）',
          title: '少女與戰車 最終章 第5話',
          date: '2026-12-03',
          time: '14:30',
          format: '2D 日語版',
          url: 'https://www.emperorcinemas.com/',
        },
      ],
    },
  ]);
  assert.equal(res1.ticketAlerts.length, 1);
  assert.equal(res1.ticketAlerts[0].isBrandNewCinema, true);

  // 同一個場次由綜合平台再掃一次，不應重複通知
  const res2 = processScanResults(state, [
    {
      sourceId: 'macaumovie',
      sourceName: 'MacauMovie',
      ok: true,
      screenings: [
        {
          cinema: '英皇戲院(葡京人)',
          title: '少女與戰車 最終章 第5話',
          date: '2026-12-03',
          time: '14:30',
          format: '2D',
          url: 'https://www.macaumovie.com/',
        },
      ],
    },
  ]);
  assert.equal(res2.ticketAlerts.length, 0);

  // 同戲院之後補開 MX4D 或新日期，應該再次通知，且優先採用特效廳 URL 與保留影廳資訊
  const res3 = processScanResults(state, [
    {
      sourceId: 'emperor',
      sourceName: '英皇戲院官網',
      ok: true,
      screenings: [
        {
          cinema: '英皇戲院（澳門葡京人）',
          title: '少女與戰車 最終章 第5話',
          date: '2026-12-03',
          time: '19:30',
          format: 'MX4D 日語版',
          hall: 'MX4D 廳',
          url: 'https://www.emperorcinemas.com/mx4d',
        },
      ],
    },
  ]);
  assert.equal(res3.ticketAlerts.length, 1);
  assert.equal(res3.ticketAlerts[0].isBrandNewCinema, false);
  assert.equal(res3.ticketAlerts[0].hasNewFormat, true);
  assert.equal(res3.ticketAlerts[0].sessions[0].hall, 'MX4D 廳');
  assert.equal(res3.ticketAlerts[0].url, 'https://www.emperorcinemas.com/mx4d');
});

test('state alerts once after consecutive error threshold', () => {
  const state = createEmptyState();
  for (let i = 1; i <= 5; i++) {
    const r = processScanResults(state, [{ sourceId: 'galaxy', sourceName: '銀河影院', ok: false, error: 'timeout' }], {
      errorThreshold: 6,
    });
    assert.equal(r.errorAlerts.length, 0);
  }
  const r6 = processScanResults(state, [{ sourceId: 'galaxy', sourceName: '銀河影院', ok: false, error: 'timeout' }], {
    errorThreshold: 6,
  });
  assert.equal(r6.errorAlerts.length, 1);
  const r7 = processScanResults(state, [{ sourceId: 'galaxy', sourceName: '銀河影院', ok: false, error: 'timeout' }], {
    errorThreshold: 6,
  });
  assert.equal(r7.errorAlerts.length, 0);
});

test('bark URL normalization and payload generation', () => {
  assert.deepEqual(normalizeBarkEndpoint('https://api.day.app/AbCdEf/'), {
    mode: 'keyPath',
    endpoint: 'https://api.day.app/AbCdEf',
  });
  assert.deepEqual(normalizeBarkEndpoint('https://bark.example.com/push'), {
    mode: 'push',
    endpoint: 'https://bark.example.com/push',
  });
  const payload = buildBarkPayload({
    title: '測試',
    body: '內容',
    url: 'https://www.emperorcinemas.com/',
    group: 'GirlsUndPanzer',
    level: 'timeSensitive',
  });
  assert.equal(payload.level, 'timeSensitive');
  assert.equal(payload.url, 'https://www.emperorcinemas.com/');
  assert.equal(normalizeText('少女與戰車～最終章～'), '少女與戰車 最終章');
  assert.equal(canonicalizeMovieTitle('4DX - 粵語版 - 魔法師的秘密王國'), '魔法師的秘密王國');
  assert.equal(canonicalizeMovieTitle('(粵語版) 魔法師的秘密王國'), '魔法師的秘密王國');
  assert.notEqual(
    canonicalizeMovieTitle('少女與戰車 最終章 第5話 特典場'),
    canonicalizeMovieTitle('少女與戰車 最終章 第5話'),
  );
});

test('cgv extractor ignores shows belonging to unrelated movies', () => {
  const shows = [
    {
      id: 106200,
      published: true,
      hold: false,
      time: '2026-12-01T11:30:00.000Z',
      avaliable: 100,
      house: { id: 58 },
      movie: { id: 1095, dialect: '粵語', attr1: null, parent: null },
    },
    {
      id: 106201,
      published: true,
      hold: false,
      time: '2026-12-03T10:30:00.000Z',
      avaliable: 50,
      house: { id: 55 },
      movie: { id: 1199, dialect: '日語', attr1: { name: '4DX' }, parent: null },
    },
  ];
  const houses = [
    { id: 55, name: '4DX' },
    { id: 58, name: '4院' },
  ];

  // 尚未開賣的 1198 不應混入 1095 或 1199 的場次
  const upcomingOnly = extractCGVScreeningsForMovie(
    { id: 1198, title: '少女與戰車 最終章 ～第5話～', tags: ['Type I'] },
    shows,
    houses,
  );
  assert.equal(upcomingOnly.length, 0);

  // 已開賣的 1199 只能保留 1199 自己的 4DX 場次
  const onSale4dx = extractCGVScreeningsForMovie(
    { id: 1199, title: '4DX - 少女與戰車 最終章 ～第5話～', tags: ['4DX', 'Type I'] },
    shows,
    houses,
  );
  assert.equal(onSale4dx.length, 1);
  assert.equal(onSale4dx[0].date, '2026-12-03');
  assert.equal(onSale4dx[0].time, '18:30');
  assert.equal(onSale4dx[0].format, '4DX 日語');
  assert.equal(onSale4dx[0].hall, '4DX');
});
