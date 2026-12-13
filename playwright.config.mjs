import { defineConfig } from '@playwright/test'

const preview = process.env.SHOWCASE_PREVIEW === '1'
const previewUrl = 'http://127.0.0.1:4190'
export default defineConfig({
  testDir:'./e2e',
  ...(preview ? {
    testMatch: '**/showcase.spec.mjs',
    webServer: {
      command:'npm exec -w frontend -- vite preview --host 127.0.0.1 --port 4190 --strictPort',
      url:previewUrl,
      reuseExistingServer:false,
    },
  } : {}),
  workers:1,
  timeout:180000,
  expect:{timeout:30000},
  use:{
    baseURL:preview ? previewUrl : process.env.DEVMIND_TEST_URL || 'http://localhost:3000',
    actionTimeout:30000,
    navigationTimeout:45000,
    channel:'chrome',
    viewport:{width:1440,height:1000},
    screenshot:'only-on-failure',
  },
})
