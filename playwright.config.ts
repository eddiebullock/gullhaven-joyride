import { defineConfig } from '@playwright/test';

const ci = !!process.env.CI;
const external = process.env.GAME_URL;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: ci ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: external ?? 'http://localhost:4173/gullhaven-joyride/',
    viewport: { width: 1280, height: 720 },
    // Locally drive the installed Chrome; CI installs Playwright's Chromium.
    channel: ci ? undefined : 'chrome',
    launchOptions: {
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
    },
  },
  webServer: external
    ? undefined
    : {
        command: 'npm run build && node scripts/serve-subpath.mjs 4173',
        url: 'http://localhost:4173/gullhaven-joyride/',
        reuseExistingServer: !ci,
        timeout: 180_000,
      },
});
