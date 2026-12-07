const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './test/browser',
  workers: 1,
  retries: 0,
  reporter: 'list',
  timeout: 300000,
  expect: { timeout: 20000 },
  outputDir: '/tmp/sp-task-history-playwright',
  use: {
    baseURL: process.env.SP_HISTORY_APP_URL || 'http://127.0.0.1:4242',
    userAgent: 'PLAYWRIGHT TASK-HISTORY-ISOLATED',
    locale: 'en-US',
    viewport: { width: 1280, height: 900 },
    actionTimeout: 30000,
    navigationTimeout: 60000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: process.env.SP_HISTORY_BROWSER_EXECUTABLE
      ? { executablePath: process.env.SP_HISTORY_BROWSER_EXECUTABLE }
      : {},
  },
});
