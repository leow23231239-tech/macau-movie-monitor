const TITLE_BONUS_RE =
  /特典|應援|应援|生日|感謝|感谢|特別場|特别场|優先場|优先场|優先特典|見面會|见面会|簽名|签名|馬拉松|马拉松|海報|海报|色紙|色纸|徽章|掛飾|挂饰|紀念|纪念|早鳥|早鸟|首場|首场|套卡|透卡|小卡|禮物|礼物|贈品|赠品/i;

const PLAIN_TAG_RE = /^(?:Type\s*[I1-4V]+|2D|3D|4DX|MX4D|IMAX|SphereX|Dolby.*|ATMOS|VIP|粵語|日語|英語|國語)$/i;

/**
 * 從片名、戲院場次標籤、備註欄位中萃取真實存在的特典/特別場標示（只回傳確實出現的文字）。
 */
export function extractScreeningBonus({ title = '', tags = [], notes = [] } = {}) {
  const found = [];
  const seen = new Set();

  const addLabel = (raw) => {
    const clean = String(raw || '')
      .replace(/^[\s()（）【】\[\]《》]+|[\s()（）【】\[\]《》]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean || clean.length > 50) return;
    if (PLAIN_TAG_RE.test(clean)) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      found.push(clean);
    }
  };

  // 1. 括號內標註：如 (麻衣生日場)、(刺繡掛飾特典場)、【終極特典場】
  const titleStr = String(title || '');
  for (const m of titleStr.matchAll(/[(（【\[]([^()（）【】\[\]]+)[)）】\]]/g)) {
    if (TITLE_BONUS_RE.test(m[1])) {
      addLabel(m[1]);
    }
  }

  // 2. 非括號但片名自帶特典描述（如：《...》角色海報特典場 (B)）
  const bareBonusMatch = titleStr.match(/[^\s》)）】\]]*(?:特典場|特典版|應援場|应援場|生日場|感謝場|特别场|特別場|優先場|紀念場)/i);
  if (bareBonusMatch && !found.some((x) => x.includes(bareBonusMatch[0]))) {
    addLabel(bareBonusMatch[0]);
  }

  // 3. 戲院場次 tag 陣列（例如 scheduleTagList: ['特典場']）— 必須命中特典/特別場關鍵字，避免將語言或格式誤當特典
  const tagList = Array.isArray(tags) ? tags : [tags];
  for (const tag of tagList) {
    const t = typeof tag === 'string' ? tag : tag?.name || tag?.tagName || tag?.label || '';
    if (!t || PLAIN_TAG_RE.test(String(t).trim())) continue;
    if (TITLE_BONUS_RE.test(t)) {
      addLabel(t);
    }
  }

  // 4. 戲院備註欄位（例如 hallInformation / highlight / note）
  const noteList = Array.isArray(notes) ? notes : [notes];
  for (const note of noteList) {
    const n = String(note || '').trim();
    if (n && TITLE_BONUS_RE.test(n)) {
      addLabel(n);
    }
  }

  return found.join(' / ');
}

/**
 * 從外部文章純文字中擷取最核心的特典贈品說明句子。
 */
export function extractBonusSummaryFromText(plainText, maxLen = 110) {
  const clean = String(plainText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  const sentences = clean
    .split(/(?<=[。！？\n])|(?=\s*凡購買)/)
    .map((s) => s.trim())
    .filter(Boolean);

  const giftHit = sentences.find((s) => /(?:即送|可獲贈|獲贈|可獲|附送|贈送|派發|特典[：:「【]|限量特典|入場特典)/.test(s));
  const target = giftHit || sentences.find((s) => TITLE_BONUS_RE.test(s)) || clean;
  if (target.length <= maxLen) return target;
  return `${target.slice(0, maxLen - 1)}…`;
}
