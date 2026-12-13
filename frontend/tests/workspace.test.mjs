import test from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../src/services/api.js'

test('workspace loads only section data and defers source bodies',async t=>{
  const urls=[]
  t.mock.method(globalThis,'fetch',async url=>{
    urls.push(url)
    return Response.json([{id:'file-id',path:'main.js',content:'sample'}])
  })
  for(const [section,expected] of [['docs',['documents']],['analysis',['files','reports']],['source',['files']],['chat',['files']]]) {
    urls.length=0
    const data=await api.workspace('test',undefined,section)
    assert.deepEqual(urls.map(url=>url.split('?')[0].split('/').at(-1)),expected)
    if(section==='source') {
      assert.match(urls[0],/metadata=true/)
      assert.equal(data.fileIds['main.js'],'file-id')
    }
    if(section==='docs') assert.equal(data.documents.length,1)
  }
})
