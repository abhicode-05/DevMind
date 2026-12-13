import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

test('repository tools generate, persist, copy and export reviewed Markdown', { timeout: 180000 }, async () => {
  const base = process.env.DEVMIND_TEST_URL || 'http://localhost:3000'
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  const headers = { 'X-DevMind-Request': '1' }
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  let resource
  try {
    await page.goto(base + '/login')
    await page.getByRole('button', { name: 'Open development demo' }).click()
    await page.waitForURL('**/dashboard')
    const name = 'tools-' + randomUUID()
    const created = await context.request.post(base + '/api/repositories', { headers, data: { owner: 'browser-test', name } })
    assert.equal(created.status(), 201)
    resource = base + '/api/repositories/' + (await created.json()).id
    const content = 'def add(x, y):\n    return x + y\n\ndef broken(items=[]):\n    return None.value\n'
    assert.equal((await context.request.post(resource + '/files', { headers, data: { path: 'maths.py', content } })).status(), 201)
    await page.goto(base + '/repos/browser-test/' + name)
    for (const [slug, label] of Object.entries({documentation:'Documentation generator', bugs:'Bug detection',
      complexity:'Complexity analyzer', tests:'Unit test generator', explanation:'Code explanation'})) {
      await page.getByRole('navigation', { name: 'Developer tools' }).getByRole('link', {name: label}).click()
      if (slug !== 'documentation' && slug !== 'bugs') await page.getByLabel('Last line').fill('2')
      if (slug === 'explanation') await page.getByLabel('Experience level').selectOption('advanced')
      await page.getByRole('button', {name: 'Generate report'}).click()
      await page.getByText('Report saved.', {exact: true}).waitFor()
      const history = await (await context.request.get(resource + '/tools/' + slug)).json()
      assert.equal(history.length, 1)
      assert.equal(history[0].payload.tool, slug)
      assert.equal(history[0].payload.provider, 'mock')
      if (slug === 'bugs') {
        assert.deepEqual(history[0].payload.static_findings.map(f => f.line).sort(), [4, 5])
        await page.getByRole('heading', {name:'Confirmed static-analysis findings'}).waitFor()
      }
      if (slug === 'tests') assert.match(await page.locator('.report-body').innerText(), /add\(3, 2\) == 5/)
      await page.reload()
      const copy = page.getByRole('button', {name:'Copy Markdown'})
      await copy.click()
      const clipboard = await page.evaluate(() => navigator.clipboard.readText())
      assert.match(clipboard, /maths\.py/)
      const download = page.waitForEvent('download')
      await page.getByRole('button', {name:'Export Markdown'}).click()
      const file = await download
      assert.equal(await readFile(await file.path(), 'utf8'), clipboard.replaceAll('\r\n', '\n'))
    }
    const invalid = await context.request.post(resource + '/tools/bugs', {
      headers, data: {selection:{path:'maths.py',start:1,end:1000}},
    })
    assert.equal(invalid.status(), 422)
    const anonymous = await browser.newContext()
    try { assert.equal((await anonymous.request.get(resource + '/tools/bugs')).status(), 401) }
    finally { await anonymous.close() }
    const files = await (await context.request.get(resource + '/files')).json()
    assert.equal(files.length, 1)
    assert.equal(files[0].content, content)
    assert.deepEqual(errors, [])
  } finally {
    try { if (resource) assert.equal((await context.request.delete(resource, {headers})).status(), 204) }
    finally { await browser.close() }
  }
})
