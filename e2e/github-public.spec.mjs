import { test, expect } from '@playwright/test'

// Opt in on a disposable development stack. Never use a public demo or paid provider.
test('real GitHub import, queued indexing, retrieval and persisted history', async ({ browser, baseURL }) => {
  test.skip(process.env.TEST_PUBLIC_GITHUB !== '1', 'Requires GitHub connectivity and a local demo stack')
  expect(new URL(baseURL).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/)
  const context = await browser.newContext({baseURL})
  const page = await context.newPage()
  const api = context.request
  const headers = {'X-DevMind-Request':'1'}
  const login = async () => {
    await page.goto('/login')
    await page.getByRole('button',{name:'Open development demo'}).click()
    await page.waitForURL('**/dashboard')
    expect((await (await api.get('/api/auth/me')).json()).providers.offline).toBe(true)
  }
  let root
  try {
    expect((await api.get('/api/repositories')).status()).toBe(401)
    await login()
    await page.goto('/import')
    await page.getByLabel('GitHub repository URL').fill('https://github.com/octocat/Hello-World')
    const pending = page.waitForResponse(r=>r.url().endsWith('/api/import') && r.request().method()==='POST')
    await page.getByRole('button',{name:'Import repository',exact:true}).click()
    const created=await pending
    expect(created.status(), 'Use a clean database without an existing octocat/Hello-World import').toBe(202)
    const repo=await created.json()
    root='/api/repositories/'+repo.id
    expect(repo.sample).toBe(false)
    await expect.poll(async()=>{
      const [job]=await (await api.get(root+'/jobs')).json()
      return job.status
    }, {timeout:90000, intervals:[1000,2000,4000]}).toBe('COMPLETED')
    const files=await (await api.get(root+'/files')).json()
    expect(files.some(f=>f.path==='README' && /Hello World/i.test(f.content))).toBe(true)
    const git=await (await api.get(root+'/git/commits')).json()
    expect(git.items.length).toBeGreaterThan(1)
    const base=git.items.at(-1).sha, target=git.items[0].sha
    const comparison=await api.get(root+'/git/compare?base='+base+'&target='+target)
    expect(comparison.status()).toBe(200)
    expect((await comparison.json()).files.length).toBeGreaterThan(0)
    const chatPath='/repos/'+repo.owner+'/'+repo.name+'/chat'
    await page.goto(chatPath)
    await expect(page.getByRole('button',{name:'Trace dependencies'})).toBeVisible()
    await page.getByLabel('Message the assistant').fill('Hello World')
    await page.getByRole('button',{name:'Send message'}).click()
    await expect(page.locator('.citation').first()).toContainText('README')
    await page.goto('/settings')
    await page.getByRole('button',{name:'Sign out'}).click()
    await page.waitForURL('**/login')
    expect((await api.get(root)).status()).toBe(401)
    await login()
    await page.goto(chatPath)
    await expect(page.locator('.message').last()).toContainText(/Hello World/i)
    await expect(page.locator('.citation').first()).toContainText('README')
  } finally {
    if(root){
      if((await api.get('/api/auth/me')).status()===401) await api.post('/api/auth/demo',{headers})
      expect((await api.delete(root,{headers})).status()).toBe(204)
    }
    await context.close()
  }
})
