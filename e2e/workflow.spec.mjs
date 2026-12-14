import { expect, test } from '@playwright/test'

test('offline login through queued import, source, AI tools, graph and comparison',async({page})=>{
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  const screenshot = async (name,selector) => {
    if (process.env.CAPTURE_DOCS === '1') {
      await page.evaluate(()=>document.fonts.ready)
      await page.locator(selector).screenshot({path:'docs/screenshots/'+name+'.png',animations:'disabled'})
    }
  }
  const link = name=>page.getByRole('link',{name,exact:true})
  const button = name=>page.getByRole('button',{name,exact:true})
  await page.goto('/login')
  await button('Open development demo').click()
  await page.waitForURL('**/dashboard')
  await link('Import repository').first().click()
  const created=page.waitForResponse(r=>r.url().endsWith('/api/import') && r.request().method()==='POST')
  await button('Import offline sample').click()
  const response=await created
  expect(response.status()).toBe(202)
  const repo=await response.json()
  expect(repo.sample).toBe(true)
  const api='/api/repositories/'+repo.id
  try {
    await expect(page.getByText(/Import · completed/i)).toBeVisible({timeout:90000})
    await expect(page.locator('.monaco-editor').first()).toBeVisible()
    await link('Source').click()
    await button('math_ops.py').click()
    await expect(page.locator('.monaco-editor .view-lines')).toContainText('def add')
    await link('AI chat').click()
    const chat = page.locator('.standalone-chat')
    await expect(chat.getByRole('button',{name:'Trace dependencies'})).toBeVisible()
    await chat.getByLabel('Message the assistant').fill('Where is def add left right defined?')
    await chat.getByRole('button',{name:'Send message'}).click()
    await expect(button('Regenerate response')).toBeVisible()
    await expect(page.getByText(/Mock AI · offline/).first()).toBeVisible()
    await expect(page.locator('a.citation').first()).toBeVisible()
    await screenshot('chat','.standalone-chat')
    await page.reload()
    await expect(button('Regenerate response')).toBeVisible()
    for(const [label,expected] of [['Documentation generator','Number Lab'],['Bug detection','Confirmed static-analysis findings'],['Unit test generator','add(3, 2) == 5']]){
      await link(label).click()
      if(label!=='Documentation generator') {
        await page.getByLabel('Source file').selectOption('src/math_ops.py')
        await page.getByLabel('Last line').fill('2')
      }
      await button('Generate report').click()
      await expect(page.getByText('Report saved.',{exact:true})).toBeVisible()
      await expect(page.locator('.report-body')).toContainText(expected)
      await expect(page.locator('.report-body')).toContainText('Mock AI')
      if(label==='Unit test generator') await screenshot('tests','.tool-layout')
    }
    await link('Dependencies').click()
    await expect(page.locator('.react-flow__edge')).toHaveCount(1)
    await page.locator('.dep-node').filter({hasText:'math_ops.py'}).click()
    await expect(page.getByLabel('Source preview')).toContainText('return left + right')
    await screenshot('graph','.dep-view')
    await link('Compare').click()
    await expect(page.getByText(/Correct the addition operator/).first()).toBeVisible()
    const base = page.getByLabel('Base commit')
    const target = page.getByLabel('Target commit')
    const revision = (selector,message) => selector.locator('option').filter({hasText:message}).getAttribute('value')
    await base.selectOption(await revision(base,'Introduce arithmetic helpers'))
    await target.selectOption(await revision(target,'Correct the addition operator'))
    await button('Compare').click()
    await expect(page.locator('.monaco-diff-editor .line-insert').first()).toBeVisible()
    await button('Summarize changes').click()
    await expect(page.getByText('Potential regression risks')).toBeVisible()
    await screenshot('comparison','.history-result')
    expect(errors).toEqual([])
  } finally {
    const removed=await page.request.delete(api,{headers:{'X-DevMind-Request':'1'}})
    expect(removed.status()).toBe(204)
  }
})
