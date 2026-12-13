import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'

test('dependency graph opens real file details and source', {timeout:90000}, async()=>{
  const base=process.env.DEVMIND_TEST_URL || 'http://localhost:3000'
  const browser=await chromium.launch({channel:'chrome',headless:true})
  const context=await browser.newContext(), page=await context.newPage()
  const api=context.request, headers={'X-DevMind-Request':'1'}
  let resource
  try {
    await page.goto(base+'/login')
    await page.getByRole('button',{name:'Open development demo'}).click()
    await page.waitForURL('**/dashboard')
    const name='graph-'+randomUUID()
    const response=await api.post(base+'/api/repositories',{headers,data:{owner:'browser-test',name}})
    assert.equal(response.status(),201)
    resource=base+'/api/repositories/'+(await response.json()).id
    for(const [path,content] of [['src/a.ts',"import './b'; import './missing';"],['src/b.ts',"import './a'; export const b=1;"]]) {
      assert.equal((await api.post(resource+'/files',{headers,data:{path,content}})).status(),201)
    }
    await page.goto(base+'/repos/browser-test/'+name+'/dependencies')
    const unauthenticated = await browser.newContext()
    try { assert.equal((await unauthenticated.request.get(resource+'/dependencies')).status(),401) }
    finally { await unauthenticated.close() }
    const node=page.locator('.react-flow__node').filter({hasText:'src/a.ts'})
    await node.click()
    await page.getByLabel('Source preview').getByText("import './b';",{exact:false}).waitFor()
    await page.getByText('Unresolved imports (1)', {exact:true}).waitFor()
    await page.getByRole('button',{name:'Fullscreen',exact:true}).click()
    await page.getByRole('button',{name:'Exit fullscreen',exact:true}).click()
    await page.getByLabel('Language',{exact:true}).selectOption('TypeScript')
    await page.getByLabel('Dependency focus').selectOption('circular')
    await page.getByLabel('Group directories').check()
    await page.locator('.dep-directory').waitFor()
    await page.getByLabel('Search files and modules').fill('b.ts')
    assert.equal(await page.locator('.dep-node').count(),1)
    await page.locator('.dep-node').click()
    await page.getByRole('link',{name:'Open in source explorer'}).click()
    await page.waitForURL('**/source?file=src%2Fb.ts')
    await page.locator('.monaco-editor').first().waitFor()
  } finally {
    try { if(resource) assert.equal((await api.delete(resource,{headers})).status(),204) }
    finally { await browser.close() }
  }
})
