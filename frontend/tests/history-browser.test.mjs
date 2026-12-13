import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

test(
  'compare commits in Monaco and review patch coverage',
  { timeout: 90000 },
  async () => {
    const baseURL = process.env.DEVMIND_TEST_URL || 'http://localhost:3000'
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    try {
      const page = await browser.newPage()
      const errors = []
      page.on('pageerror', (err) => errors.push(err.message))
      const base = 'a'.repeat(40),
        target = 'b'.repeat(40)
      const commits = [
        { sha: target, message: 'Adjust result' },
        { sha: base, message: 'Initial result' },
      ].map((c) => ({ ...c, parents: [], author: 'Test', committer: 'Test' }))
      await page.route('**/git/**', async (route) => {
        const kind = new URL(route.request().url()).pathname.split('/').at(-1)
        const data = {
          branches: { items: [{ name: 'main', sha: target }], more: false },
          commits: { items: commits, more: false },
          compare: {
            base,
            target,
            mergeBase: base,
            status: 'ahead',
            ahead: 1,
            behind: 0,
            incomplete: true,
            fileLimit: false,
            files: [
              {
                path: 'src/a.js',
                status: 'modified',
                additions: 1,
                deletions: 1,
                patch: '@@ -3 +3 @@\n-return 1\n+return 2',
                incomplete: false,
              },
              {
                path: 'image.png',
                status: 'modified',
                additions: 0,
                deletions: 0,
                patch: '',
                incomplete: true,
              },
            ],
          },
          summary: {
            provider: 'mock',
            includedFiles: 1,
            partial: true,
            summary: 'One patch.',
            functionality: 'Review the return value.',
            risks: 'Review callers.',
          },
        }
        await route.fulfill({ json: data[kind] })
      })
      await page.goto(baseURL + '/login')
      await page.getByRole('button', { name: 'Open development demo' }).click()
      await page.waitForURL('**/dashboard')
      const repos = await (
        await page.request.get(baseURL + '/api/repositories')
      ).json()
      const repo = repos[0]
      await page.goto(
        baseURL + '/repos/' + repo.owner + '/' + repo.name + '/compare',
      )
      await page.getByLabel('Base commit').selectOption(base)
      await page.getByLabel('Target commit').selectOption(target)
      await page.getByRole('button', { name: 'Compare', exact: true }).click()
      await page.locator('.monaco-diff-editor').waitFor()
      await page.locator('.monaco-diff-editor .line-insert').first().waitFor()
      await page.getByRole('button', { name: 'Summarize changes' }).click()
      await page.getByText('Review callers.').waitFor()
      await page
        .getByRole('combobox', { name: 'Changed file', exact: true })
        .selectOption('1')
      await page.getByText(/Patch unavailable/).waitFor()
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  },
)
