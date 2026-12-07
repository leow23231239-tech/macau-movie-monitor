import { isTargetMovie, normalizeText } from '../matcher.mjs';
import { extractBonusSummaryFromText } from '../bonus.mjs';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'zh-HK,zh-TW;q=0.9',
};

const BONUS_INFO_RE =
  /特典|海報|海报|色紙|色纸|贈品|赠品|小卡|透卡|套卡|徽章|掛飾|挂饰|紀念冊|紀念卡|應援場|应援场|生日場|生日场|感謝場|感谢场|特別場|特别场|優先場|优先场|禮品|礼品|入場.*贈/i;

const CINEMA_OR_DIST_RE = /戲院|影院|影城|電影|上映|場次|戲票|購票|入場|木棉花|Muse|新映|羚邦|MCL|英皇|銀河|新濠|Studio City|CGV|博納|百老匯/i;
const NOISE_EVENT_RE = /(?:展覽|主題Cafe|咖啡廳|模型|黏土人|一番賞|手辦|Pop Up Store|期間限定店)/i;
const TAIWAN_ONLY_RE = /(?:全台|台灣|臺灣|台北|新北|桃園|台中|臺中|台南|臺南|高雄|威秀|秀泰|國賓|新光影城|美麗華|松菸|in89|樂聲)/i;
const HK_MACAU_RE = /(?:香港|澳門|港澳|木棉花香港|Muse\s*HK|新映|羚邦|MCL|英皇|百老匯|銀河|新濠|CGV|博納)/i;

export function decodeHtmlText(html) {
  return String(html || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|tr|li|h\d)>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#8217;|&#039;/g, "'")
    .replace(/\uFFFC/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isWithinMaxAge(dateInput, maxAgeDays, nowMs) {
  if (!dateInput) return true;
  const ts = Date.parse(dateInput);
  if (Number.isNaN(ts)) return true;
  const ageDays = (nowMs - ts) / (1000 * 60 * 60 * 24);
  return ageDays <= maxAgeDays && ageDays >= -2;
}

export function parseACGEventPosts(posts = [], topic, { maxAgeDays = 45, nowMs = Date.now() } = {}) {
  const results = [];
  for (const p of posts) {
    const title = decodeHtmlText(p?.title?.rendered || '');
    const contentText = decodeHtmlText(p?.content?.rendered || p?.excerpt?.rendered || '');
    const combined = `${title}\n${contentText}`;
    if (!title || !isWithinMaxAge(p.date_gmt || p.date, maxAgeDays, nowMs)) continue;
    if (!isTargetMovie([title, contentText], topic.keywords || [])) continue;
    if (!BONUS_INFO_RE.test(combined)) continue;
    if (!CINEMA_OR_DIST_RE.test(combined)) continue;
    if (NOISE_EVENT_RE.test(title) && !/(?:戲院|電影|上映|入場|戲票)/.test(title)) continue;

    results.push({
      id: `acgevent:${p.id}`,
      topicId: topic.id,
      topicName: topic.name,
      title,
      summary: extractBonusSummaryFromText(contentText, 120) || title,
      publishedAt: p.date || '',
      sourceName: 'ACGEvent 動漫情報',
      url: p.link || 'https://acgevent.com/',
    });
  }
  return results;
}

export function parseGoogleNewsRss(xmlText = '', topic, { maxAgeDays = 45, nowMs = Date.now() } = {}) {
  const results = [];
  const itemMatches = String(xmlText || '').matchAll(/<item>([\s\S]*?)<\/item>/g);
  for (const m of itemMatches) {
    const block = m[1];
    const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '';
    const rawLink = block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '';
    const rawDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || '';
    const rawSource = block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || '';

    const fullTitle = decodeHtmlText(rawTitle);
    const title = fullTitle.replace(/\s+-\s+[^-]+$/, '').trim() || fullTitle;
    const url = decodeHtmlText(rawLink);
    const pubDate = decodeHtmlText(rawDate);
    const media = decodeHtmlText(rawSource) || '香港新聞';

    if (!title || !isWithinMaxAge(pubDate, maxAgeDays, nowMs)) continue;
    if (!isTargetMovie(title, topic.keywords || [])) continue;
    if (!BONUS_INFO_RE.test(title)) continue;
    if (NOISE_EVENT_RE.test(title) && !/(?:戲院|電影|上映|入場|戲票)/.test(title)) continue;
    if (TAIWAN_ONLY_RE.test(title) && !HK_MACAU_RE.test(title)) continue;

    const cleanKey = normalizeText(title).slice(0, 80);
    if (!cleanKey) continue;

    results.push({
      id: `gnews:${topic.id}:${cleanKey}`,
      topicId: topic.id,
      topicName: topic.name,
      title,
      summary: title,
      publishedAt: pubDate,
      sourceName: `新聞快訊 (${media})`,
      url: url || 'https://news.google.com/',
    });
  }
  return results;
}

export async function scrapeBonusWeb(movieTopics = [], { maxAgeDays = 45 } = {}) {
  const nowMs = Date.now();
  const bonusMap = new Map();
  const errors = [];
  let succeededFetches = 0;

  // 1. ACGEvent WordPress REST API（收錄木棉花香港、英皇、MCL、新映、羚邦特典公告）
  const acgSeenPostIds = new Set();
  for (const topic of movieTopics) {
    const queries = topic.webQueries?.length ? topic.webQueries : (topic.keywords || []).slice(0, 2);
    for (const q of queries) {
      const apiUrl = `https://acgevent.com/wp-json/wp/v2/posts?per_page=10&search=${encodeURIComponent(q)}`;
      try {
        const res = await fetch(apiUrl, { headers: HEADERS, signal: AbortSignal.timeout(12000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const posts = await res.json();
        succeededFetches += 1;
        const freshPosts = (Array.isArray(posts) ? posts : []).filter((p) => {
          if (!p?.id || acgSeenPostIds.has(p.id)) return false;
          acgSeenPostIds.add(p.id);
          return true;
        });
        for (const item of parseACGEventPosts(freshPosts, topic, { maxAgeDays, nowMs })) {
          bonusMap.set(item.id, item);
        }
      } catch (err) {
        errors.push(`ACGEvent(${q}): ${err.message}`);
      }
    }
  }

  // 2. Google News 香港新聞 RSS（捕捉新聞媒體/院線發布的新特典與特別場報導）
  for (const topic of movieTopics) {
    const primaryQuery = topic.webQueries?.[0] || topic.name || topic.keywords?.[0];
    if (!primaryQuery) continue;
    const rssQuery = `"${primaryQuery}" (特典 OR 入場禮品 OR 海報 OR 色紙 OR 贈品 OR 應援場 OR 生日場 OR 感謝場) (香港 OR 澳門 OR 港澳 OR 木棉花 OR 英皇 OR 銀河 OR 新濠 OR CGV OR 戲院) when:30d`;
    const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(rssQuery)}&hl=zh-HK&gl=HK&ceid=HK:zh-Hant`;
    try {
      const res = await fetch(rssUrl, { headers: HEADERS, signal: AbortSignal.timeout(12000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const xml = await res.text();
      succeededFetches += 1;
      for (const item of parseGoogleNewsRss(xml, topic, { maxAgeDays, nowMs })) {
        if (!bonusMap.has(item.id)) {
          bonusMap.set(item.id, item);
        }
      }
    } catch (err) {
      errors.push(`GoogleNews(${primaryQuery}): ${err.message}`);
    }
  }

  if (succeededFetches === 0 && errors.length > 0) {
    throw new Error(`網路特典爬蟲全部失敗 (${errors.slice(0, 3).join('; ')})`);
  }

  return [...bonusMap.values()].sort((a, b) => Date.parse(b.publishedAt || 0) - Date.parse(a.publishedAt || 0));
}
