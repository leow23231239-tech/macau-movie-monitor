export function normalizeText(str) {
  if (!str) return '';
  return String(str)
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, ' ')
    .replace(/[～~：:・·\-—–_「」『』《》【】()（）\[\]!！?？,，.。/／]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function isTargetMovie(titles, keywords) {
  const candidates = Array.isArray(titles) ? titles : [titles];
  const normalizedKeywords = keywords.map(normalizeText).filter(Boolean);

  for (const title of candidates) {
    const normTitle = normalizeText(title);
    if (!normTitle) continue;
    for (const kw of normalizedKeywords) {
      if (normTitle.includes(kw)) {
        return true;
      }
    }
  }
  return false;
}

const CINEMA_ALIASES = [
  { id: 'emperor_lisboeta', name: '英皇戲院（澳門葡京人）', patterns: ['英皇', '葡京人', 'emperor', 'lisboeta'] },
  { id: 'galaxy', name: '銀河影院（澳門銀河）', patterns: ['銀河', 'galaxy'] },
  { id: 'cgv_nova', name: 'CGV 影院（星皓廣場）', patterns: ['cgv', '星皓'] },
  { id: 'bona_yoho', name: '博納國際影城（金銀島店）', patterns: ['博納', '博纳', '金銀島', '金银岛', 'bona'] },
  { id: 'studiocity', name: '影滙戲院（新濠影滙）', patterns: ['影滙', '影匯', '新濠', 'studio city', 'studiocity'] },
  { id: 'alegria', name: '永樂戲院', patterns: ['永樂', '永乐', 'alegria', 'grand theater'] },
  { id: 'da_hui_tang', name: '澳門大會堂', patterns: ['大會堂', '大会堂', 'cineteatro'] },
  { id: 'passion', name: '戀愛・電影館', patterns: ['戀愛', '恋爱', 'passion', 'cinematheque'] },
];

export function canonicalizeCinema(rawCinemaName) {
  const norm = normalizeText(rawCinemaName);
  for (const entry of CINEMA_ALIASES) {
    if (entry.patterns.some((p) => norm.includes(normalizeText(p)))) {
      return { cinemaId: entry.id, cinemaName: entry.name };
    }
  }
  const clean = String(rawCinemaName || '未知戲院').trim();
  return { cinemaId: norm || 'unknown', cinemaName: clean };
}

export function canonicalizeFormat(rawFormat) {
  const norm = normalizeText(rawFormat);
  if (!norm) return '2D';
  if (norm.includes('imax') && norm.includes('3d')) return 'IMAX 3D';
  if (norm.includes('imax')) return 'IMAX';
  if (norm.includes('mx4d')) return 'MX4D';
  if (norm.includes('4dx')) return '4DX';
  if (norm.includes('dolby cinema') || norm.includes('杜比影院') || norm.includes('杜比視界')) return 'Dolby Cinema';
  if (norm.includes('atmos') || norm.includes('杜比全景聲')) return 'Dolby Atmos';
  if (norm.includes('coronet') || norm.includes('director') || norm.includes('vip') || norm.includes('貴賓')) return 'VIP';
  if (norm.includes('3d')) return '3D';
  if (norm.includes('2d') || norm.includes('數碼') || norm.includes('標準') || norm.includes('版') || norm.includes('配音')) {
    return '2D';
  }
  return String(rawFormat).trim();
}

export function canonicalizeMovieTitle(rawTitle) {
  let s = String(rawTitle || '').trim();
  // 剝除常見的版本、語言、特效廳前綴/後綴，避免同部電影因各戲院寫法不同而分成多筆狀態
  s = s
    .replace(/[(（][^()（）]*(?:粵語|英語|日語|國語|普通話|語言|配音|字幕|版|2D|3D|4DX|MX4D|IMAX|Dolby|ATMOS|VIP)[^()（）]*[)）]/gi, ' ')
    .replace(/\b(?:2D|3D|4DX|MX4D|IMAX|Dolby\s*Cinema|Dolby\s*Atmos|ATMOS|SphereX)\b/gi, ' ')
    .replace(/\s*[-–—]\s*(?:粵語版|英語版|日語版|國語版|4DX|MX4D|IMAX|2D|3D)\s*/gi, ' ');
  return normalizeText(s) || normalizeText(rawTitle);
}

