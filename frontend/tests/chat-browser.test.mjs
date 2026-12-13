import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'

test(
  'streaming chat, source citations, regeneration, cancellation and restoration',
  { timeout: 120000 },
  async () => {
    const browser = await chromium.launch({ channel: 'chrome', headless: true })
    const context = await browser.newContext({
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    const page = await context.newPage(),
      base = process.env.DEVMIND_TEST_URL || 'http://localhost:3000',
      api = context.request
    const opts = { headers: { 'X-DevMind-Request': '1' } }
    let repo
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    try {
      await page.goto(base + '/login')
      await page.getByRole('button', { name: 'Open development demo' }).click()
      await page.waitForURL('**/dashboard')
      const name = 'stream-' + randomUUID()
      const response = await api.post(base + '/api/repositories', {
        ...opts,
        data: { owner: 'browser-test', name },
      })
      assert.equal(response.status(), 201)
      repo = await response.json()
      const resource = base + '/api/repositories/' + repo.id
      const created = await api.post(resource + '/files', {
        ...opts,
        data: {
          path: 'src/inventory.py',
          language: 'python',
          content: 'def inventory():\n    return warehouse_stock\n',
          commitSha: 'a'.repeat(40),
        },
      })
      assert.equal(created.status(), 201)
      const url = base + '/repos/browser-test/' + name + '/chat'
      await page.goto(url)
      const field = page.getByLabel('Message the assistant'),
        send = page.getByRole('button', { name: 'Send message' })
      await field.fill('Where is warehouse_stock returned?')
      const headers = page.waitForResponse(
        (r) => r.url().endsWith('/stream') && r.status() === 200,
      )
      await send.click()
      assert.match(
        (await headers).headers()['content-type'],
        /text\/event-stream/,
      )
      const cite = page.getByRole('link', { name: 'src/inventory.py:2–2' })
      await cite.waitFor()
      await page.locator('pre code.hljs .hljs-keyword').waitFor()
      await page.getByRole('button', { name: 'Copy code' }).click()
      assert.match(
        await page.evaluate(() => navigator.clipboard.readText()),
        /return warehouse_stock/,
      )
      const first = await page
        .getByLabel('Conversation', { exact: true })
        .inputValue()
      const history = () =>
        api
          .get(base + '/api/conversations/' + first + '/messages')
          .then((r) => r.json())
      const original = await history()
      assert.equal(original.length, 2)
      const done = page.waitForResponse((r) => r.url().endsWith('/stream'))
      await page.getByRole('button', { name: 'Regenerate response' }).click()
      await (await done).finished()
      assert.deepEqual(
        (await history()).map((m) => m.id),
        original.map((m) => m.id),
      )
      await cite.click()
      await page.locator('.monaco-editor .cited-line').waitFor()
      assert.match(page.url(), /start=2&end=2/)
      await page.goto(url)
      await cite.waitFor()
      await page.getByRole('button', { name: 'New conversation' }).click()
      await page.waitForFunction(
        (id) =>
          document.querySelector('[aria-label="Conversation"]').value !== id,
        first,
      )
      const second = await page
        .getByLabel('Conversation', { exact: true })
        .inputValue()
      await page.getByRole('button', { name: 'Trace dependencies' }).waitFor()
      assert.equal(await cite.count(), 0)
      const additional = await api.post(resource + '/files', {
        ...opts,
        data: {
          path: 'src/large.py',
          content: Array.from(
            { length: 1600 },
            (_, i) => 'def warehouse_' + i + '(): return ' + i,
          ).join('\n'),
        },
      })
      assert.equal(additional.status(), 201)
      const opened = page.waitForResponse(
        (r) => r.url().endsWith('/stream') && r.status() === 200,
      )
      await field.fill('What is inventory?')
      await send.click()
      await opened
      await page
        .getByRole('button', { name: 'Stop generation' })
        .evaluate((button) => button.click())
      await page.getByText('Generation stopped.').waitFor()
      assert.equal(
        (
          await (
            await api.get(base + '/api/conversations/' + second + '/messages')
          ).json()
        ).length,
        0,
      )
      await page.getByLabel('Conversation', { exact: true }).selectOption(first)
      await cite.waitFor()
      await page.reload()
      await cite.waitFor()
      assert.deepEqual(errors, [])
    } finally {
      try {
        if (repo)
          assert.equal(
            (
              await api.delete(base + '/api/repositories/' + repo.id, opts)
            ).status(),
            204,
          )
      } finally {
        await browser.close()
      }
    }
  },
)
