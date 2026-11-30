import fs from 'node:fs';
import path from 'node:path';

function loadDotEnv() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    process.loadEnvFile(envPath);
  } catch {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

export function loadConfig() {
  loadDotEnv();
  const configPath = path.resolve(process.cwd(), 'config.json');
  const raw = fs.readFileSync(configPath, 'utf8');
  const fileConfig = JSON.parse(raw);

  const extraKeywords = process.env.MOVIE_KEYWORDS
    ? process.env.MOVIE_KEYWORDS.split(',').map((s) => s.trim()).filter(Boolean)
    : [];

  const disabledSources = new Set(
    (process.env.DISABLE_SOURCES || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const sources = { ...fileConfig.sources };
  for (const id of disabledSources) {
    sources[id] = false;
  }

  return {
    ...fileConfig,
    sources,
    keywords: extraKeywords.length > 0 ? extraKeywords : fileConfig.keywords,
    barkUrl: (process.env.BARK_URL || '').trim(),
    testBark: process.env.TEST_BARK === 'true' || process.env.TEST_BARK === '1',
    stateFile: path.resolve(process.cwd(), process.env.STATE_FILE || 'state.json'),
    scanDurationSeconds: Math.max(0, Number(process.env.SCAN_DURATION_SECONDS || 0)),
    scanIntervalSeconds: Math.max(10, Number(process.env.SCAN_INTERVAL_SECONDS || 45)),
  };
}
