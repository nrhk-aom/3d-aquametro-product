import { defineConfig } from '@playwright/test';
import { resolve } from 'node:path';

export default defineConfig({
  testDir: 'tests/browser',
  workers: 2,
  timeout: 180000,
  updateSnapshots: 'none',
  snapshotPathTemplate: '{testDir}/../baseline/{arg}{ext}',
  forbidOnly: true,
  reporter: [
    ['line'],
    ['html', { open: 'never' }],
    ['json', { outputFile: '.harness-results/browser.json' }],
  ],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 1100, height: 760 },
    locale: 'ja-JP',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      env: { ...process.env, FONTCONFIG_FILE: resolve('tests/fonts.conf') },
      args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--font-render-hinting=none'],
    },
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
  },
});
