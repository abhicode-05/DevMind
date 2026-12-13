const request = require('supertest')
const {randomUUID} = require('node:crypto')
const api = request(process.env.DEVMIND_TEST_URL || 'http://localhost:3000')
const headers = {'X-DevMind-Request':'1'}
let cookie, path

beforeAll(async()=>{
  const signed = await api.post('/api/auth/demo').set(headers).expect(204)
  expect(signed.headers['set-cookie'][0]).toMatch(/HttpOnly/i)
  cookie = signed.headers['set-cookie'][0].split(';')[0]
  const created = await api.post('/api/repositories').set(headers).set('Cookie',cookie)
    .send({owner:'verify',name:randomUUID()}).expect(201)
  path = '/api/repositories/'+created.body.id
})
afterAll(async()=>{
  if(path) await api.delete(path).set(headers).set('Cookie',cookie).expect(204)
  if(cookie) await api.post('/api/auth/logout').set(headers).set('Cookie',cookie).expect(204)
})

test('authenticated routes reject guests and cross-origin writes', async()=>{
  await api.get(path).expect(401)
  await api.post(path+'/files').set('Cookie',cookie).send({}).expect(403)
  await api.post(path+'/files').set(headers).set('Cookie',cookie).set('Origin','https://untrusted.invalid').send({}).expect(403)
})
test('invalid paths and non-GitHub imports fail validation',async()=>{
  await api.post(path+'/files').set(headers).set('Cookie',cookie).send({path:'../secret',content:'x'}).expect(400)
  await api.post('/api/import').set(headers).set('Cookie',cookie).send({url:'https://localhost/sample/project'}).expect(400)
  await api.get(path+'/files?limit=101').set('Cookie',cookie).expect(400)
})
test('a new session sees saved source only in the correct repository',async()=>{
  const saved=await api.post(path+'/files').set(headers).set('Cookie',cookie).send({path:'main.py',content:'total = 42'}).expect(201)
  const other=await api.post('/api/repositories').set(headers).set('Cookie',cookie).send({owner:'verify',name:randomUUID()}).expect(201)
  const second=await api.post('/api/auth/demo').set(headers).expect(204)
  const session=second.headers['set-cookie'][0].split(';')[0]
  try {
    const file=await api.get(path+'/files/'+saved.body.id).set('Cookie',session).expect(200)
    expect(file.body.content).toBe('total = 42')
    await api.get('/api/repositories/'+other.body.id+'/files/'+saved.body.id).set('Cookie',session).expect(404)
  } finally {
    await api.delete('/api/repositories/'+other.body.id).set(headers).set('Cookie',cookie).expect(204)
    await api.post('/api/auth/logout').set(headers).set('Cookie',session).expect(204)
  }
  await api.get(path).set('Cookie',session).expect(401)
})
