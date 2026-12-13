import test from 'node:test'
import assert from 'node:assert/strict'
import { layoutGraph } from '../src/services/dependencyLayout.js'

const nodes = Array.from({length:90},(_,i)=>({id:'src/f'+i+'.ts',kind:'file',language:'TypeScript',hub:i===2,unresolved:[]}))
nodes.push({id:'\0js:react',name:'react',kind:'external',language:'TypeScript'})
const edges = nodes.slice(1).map((n,i)=>({source:nodes[i].id,target:n.id,kind:n.kind==='file'?'internal':'external'}))
const graph={nodes,edges}

test('progressive layout maintains induced edges and finite positions',()=>{
  for(const limit of [60,120]) {
    const view=layoutGraph(graph,{limit,grouped:true})
    assert.equal(view.visible,Math.min(limit,nodes.length))
    const ids=new Set(view.nodes.map(n=>n.id))
    for(const n of view.nodes) {
      assert.ok(Number.isFinite(n.position.x) && Number.isFinite(n.position.y))
      if(n.parentId) assert.ok(ids.has(n.parentId))
    }
    for(const e of view.edges) assert.ok(ids.has(e.source) && ids.has(e.target))
  }
})
test('search, focus, external and language filters apply across the complete graph',()=>{
  assert.equal(layoutGraph(graph,{search:'F89'}).visible,1)
  assert.equal(layoutGraph(graph,{focus:'hub'}).visible,1)
  assert.equal(layoutGraph(graph,{external:false}).total,90)
  assert.equal(layoutGraph(graph,{language:'Python'}).nodes.length,0)
})
