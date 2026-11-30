/**
 * Bark App iOS 推播模組
 * 支援官方 https://api.day.app/<KEY> 與自架 Bark 伺服器網址
 */
export function buildBarkPayload({ title, body, url, group, level = 'timeSensitive', isArchive = 1 }) {
  const payload = {
    title,
    body,
    level,
    group,
    isArchive,
  };
  if (url) {
    payload.url = url;
  }
  return payload;
}

export function normalizeBarkEndpoint(barkUrl) {
  const cleaned = String(barkUrl || '').trim().replace(/\/+$/, '');
  if (!cleaned) {
    throw new Error('缺少 BARK_URL 環境變數，無法發送通知');
  }
  // 支援格式:
  // 1) https://api.day.app/YOUR_KEY
  // 2) https://bark.example.com/YOUR_KEY
  // 3) https://api.day.app/push (或帶有 /push 結尾的自架端點)
  if (cleaned.endsWith('/push')) {
    return { mode: 'push', endpoint: cleaned };
  }
  return { mode: 'keyPath', endpoint: cleaned };
}

export async function sendBarkNotification(barkUrl, options) {
  const { mode, endpoint } = normalizeBarkEndpoint(barkUrl);
  const payload = buildBarkPayload(options);

  let targetUrl = endpoint;
  const body = { ...payload };

  if (mode === 'keyPath') {
    const parsed = new URL(endpoint);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length === 0) {
      throw new Error('BARK_URL 格式不正確，請包含你的 Device Key（例如 https://api.day.app/你的Key）');
    }
    const deviceKey = segments[segments.length - 1];
    const basePrefix = segments.slice(0, -1).join('/');
    parsed.pathname = (basePrefix ? `/${basePrefix}` : '') + '/push';
    targetUrl = parsed.toString();
    body.device_key = deviceKey;
  }

  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Bark 推播失敗 HTTP ${res.status}: ${text}`);
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  if (json.code && json.code !== 200) {
    throw new Error(`Bark 回傳錯誤 code=${json.code}: ${json.message || text}`);
  }
  return json;
}
