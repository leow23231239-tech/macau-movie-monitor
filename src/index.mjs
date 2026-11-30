import { loadConfig } from './config.mjs';
import { sendBarkNotification } from './bark.mjs';
import { loadState, processScanResults, saveState } from './state.mjs';
import { closeBrowser } from './browser.mjs';
import { SOURCES } from './scrapers/index.mjs';

function formatTicketAlertBody(alert) {
  const byDate = new Map();
  const extraUrls = new Set();
  for (const s of alert.sessions) {
    const key = s.date || '未知日期';
    if (!byDate.has(key)) byDate.set(key, []);
    const hallTag = s.hall ? `｜${s.hall}` : '';
    byDate.get(key).push(`${s.time} (${s.format}${hallTag})`);
    if (s.url && s.url !== alert.url) {
      extraUrls.add(s.url);
    }
  }

  const lines = [`片名：${alert.title}`];
  if (!alert.isBrandNewCinema) {
    const tags = [];
    if (alert.hasNewFormat) tags.push(`新版本: ${alert.newFormats.join(', ')}`);
    if (alert.hasNewDate) tags.push(`新日期: ${alert.newDates.join(', ')}`);
    if (tags.length > 0) lines.push(`異動：${tags.join(' / ')}`);
  }

  const sortedDates = [...byDate.keys()].sort();
  for (const d of sortedDates.slice(0, 5)) {
    const times = [...new Set(byDate.get(d))].sort().slice(0, 6).join('、');
    lines.push(`${d}：${times}`);
  }
  if (sortedDates.length > 5) {
    lines.push(`...共 ${sortedDates.length} 天場次`);
  }
  if (extraUrls.size > 0) {
    lines.push(`其他場次連結：${[...extraUrls].slice(0, 2).join(' ')}`);
  }
  return lines.join('\n');
}

async function runSource(source, keywords) {
  const started = Date.now();
  try {
    const screenings = await source.run(keywords);
    const ms = Date.now() - started;
    console.log(`[OK] ${source.name}: 找到 ${screenings.length} 個符合場次 (${ms}ms)`);
    return {
      sourceId: source.id,
      sourceName: source.name,
      ok: true,
      screenings,
    };
  } catch (err) {
    const ms = Date.now() - started;
    console.error(`[FAIL] ${source.name} (${ms}ms): ${err.message}`);
    return {
      sourceId: source.id,
      sourceName: source.name,
      ok: false,
      error: err.message,
      screenings: [],
    };
  }
}

async function runSingleScan(config, enabledSources, state) {
  // 先平行執行純 HTTP 來源，再依序執行需要共享瀏覽器的來源（避免佔用過多記憶體），
  // 統一由 runSource 隔離錯誤確保單一來源失敗不影響其他來源
  const httpIds = new Set(['galaxy', 'cgv', 'studiocity', 'passion', 'macaumovie', 'hkmovie6', 'cyberctm']);
  const httpSources = enabledSources.filter((s) => httpIds.has(s.id));
  const browserSources = enabledSources.filter((s) => !httpIds.has(s.id));

  const httpResults = await Promise.all(httpSources.map((s) => runSource(s, config.keywords)));
  const browserResults = [];
  for (const s of browserSources) {
    browserResults.push(await runSource(s, config.keywords));
  }

  const allResults = [...httpResults, ...browserResults];
  const { ticketAlerts, errorAlerts } = processScanResults(state, allResults, {
    errorThreshold: config.consecutiveErrorAlertThreshold || 6,
  });

  if (ticketAlerts.length > 0) {
    console.log(`\n🚨 偵測到 ${ticketAlerts.length} 則開賣/加開通知！`);
    for (const alert of ticketAlerts) {
      const title = alert.isBrandNewCinema
        ? `🎬 開賣通知！${alert.cinemaName}`
        : `🔥 加開通知！${alert.cinemaName}`;
      const body = formatTicketAlertBody(alert);
      console.log(`--- ${title} ---\n${body}\nURL: ${alert.url}\n`);

      if (config.barkUrl) {
        await sendBarkNotification(config.barkUrl, {
          title,
          body,
          url: alert.url,
          group: config.bark?.group || 'GirlsUndPanzer',
          level: config.bark?.level || 'timeSensitive',
          isArchive: config.bark?.isArchive ?? 1,
        });
      } else {
        console.warn('[警告] 未設定 BARK_URL，略過發送 Bark 通知');
      }
    }
  } else {
    console.log('\n目前尚未發現新開賣或加開的目標場次。');
  }

  if (errorAlerts.length > 0) {
    const summary = errorAlerts.map((e) => `• ${e.sourceName} (連敗 ${e.consecutiveFailures} 次): ${e.error}`).join('\n');
    console.warn(`\n⚠️ 以下來源連續失敗達閾值：\n${summary}`);
    if (config.barkUrl) {
      await sendBarkNotification(config.barkUrl, {
        title: '⚠️ 澳門戲院監控部分來源異常',
        body: summary,
        group: config.bark?.group || 'GirlsUndPanzer',
        level: 'active',
        isArchive: 1,
      }).catch((err) => console.error('[Bark 異常通知發送失敗]', err.message));
    }
  }

  saveState(config.stateFile, state);
}

async function main() {
  const config = loadConfig();

  if (config.testBark) {
    if (!config.barkUrl) {
      throw new Error('已啟用 TEST_BARK，但未設定 BARK_URL');
    }
    await sendBarkNotification(config.barkUrl, {
      title: '🎬 測試成功！澳門戲院監控已連線',
      body: '《少女與戰車》開賣時，將會透過此方式發送時效性通知到你的 iPhone！',
      url: 'https://www.macaumovie.com/tc',
      group: config.bark?.group || 'GirlsUndPanzer',
      level: config.bark?.level || 'timeSensitive',
      isArchive: config.bark?.isArchive ?? 1,
    });
    console.log('[Bark] 測試通知已發送！');
    return;
  }

  const enabledSources = SOURCES.filter((s) => config.sources?.[s.id] !== false);
  const state = loadState(config.stateFile);
  const loopStartedAt = Date.now();
  let round = 0;

  while (true) {
    round += 1;
    console.log(`\n=== 第 ${round} 輪掃描（共 ${enabledSources.length} 個來源）關鍵字: ${config.keywords.join(', ')} ===`);
    await runSingleScan(config, enabledSources, state);

    if (config.scanDurationSeconds <= 0) {
      break;
    }
    const elapsedSeconds = (Date.now() - loopStartedAt) / 1000;
    if (elapsedSeconds + config.scanIntervalSeconds >= config.scanDurationSeconds) {
      console.log(`已運行 ${Math.round(elapsedSeconds)} 秒，結束本次高密度巡檢循環。`);
      break;
    }
    console.log(`等待 ${config.scanIntervalSeconds} 秒後進行下一輪掃描...`);
    await new Promise((resolve) => setTimeout(resolve, config.scanIntervalSeconds * 1000));
  }
}

main()
  .catch((err) => {
    console.error('執行發生未預期錯誤:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeBrowser();
  });
