import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir:'./e2e',
  workers:1,
  timeout:180000,
  expect:{timeout:30000},
  use:{
    baseURL:process.env.DEVMIND_TEST_URL || 'http://localhost:3000',
    channel:'chrome',
    viewport:{width:1440,height:1000},
    screenshot:'only-on-failure',
  },
})
