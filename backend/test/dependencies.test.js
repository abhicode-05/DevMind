import test from 'node:test'
import assert from 'node:assert/strict'
import { dependencyGraph } from '../src/services/dependencies/graph.js'
const graph = files => dependencyGraph(Object.entries(files).map(([path,content])=>({path,content})))
const node = (g,path) => g.nodes.find(n => n.id === path)
const targets = (g,path) => g.edges.filter(e => e.source === path).map(e => e.target)

test('CSS adapter recognizes static stylesheet imports', () => {
  const g = graph({'style/main.css': '@import url("base.css") screen;\n@import "https://example.org/theme.css";',
    'style/base.css': 'body { color: black; }'})
  assert.deepEqual(targets(g,'style/main.css'), ['style/base.css'])
  assert.equal(node(g,'style/main.css').unresolved[0].line,2)
})

test('JavaScript and TypeScript parse literal references, aliases and exports', () => {
  const g = graph({
    'src/a.ts': "import type {B} from './b.js'; export {B} from '@/b'; import('react/jsx-runtime'); import(name);",
    'src/b.ts': "export interface B {}; export {default as A} from './a';",
    'tsconfig.json': '{"compilerOptions":{"paths":{"@/*":["src/*"]}}}',
    'package.json': '{"dependencies":{"react":"*"}}',
    'src/shadow.js': "function f(require) { require('./a') }; // import './b'\nexports.value = 2;",
  })
  assert.equal(node(g,'src/a.ts').unresolved[0].reason,'Computed module specifier')
  const edge = g.edges.find(e => e.source === 'src/a.ts' && e.target === 'src/b.ts')
  assert.equal(edge.references.length,2)
  assert.equal(edge.circular,true)
  assert.ok(node(g,'src/b.ts').exports.includes('B'))
  assert.deepEqual(node(g,'src/shadow.js').exports,['value'])
  assert.deepEqual(targets(g,'src/shadow.js'),[])
  assert.equal(g.nodes.find(n=>n.kind==='external').name,'react')
})

test('Python aliases, grouped imports, package-relative imports and public exports', () => {
  const g = graph({'pkg/a.py': 'from . import b as helper\nfrom .b import (run as r,)\nimport os.path as p, unknown\n__all__ = ["entry"]\ndef entry(): pass',
    'pkg/b.py':'from .a import entry\ndef run(): pass','pkg/__init__.py':''})
  const a=node(g,'pkg/a.py')
  assert.deepEqual(a.exports,['entry'])
  assert.equal(a.unresolved[0].spec,'unknown')
  assert.equal(a.circular,true)
  assert.deepEqual(g.edges.find(e=>e.source===a.id && e.target==='pkg/b.py').references.map(r=>r.line),[1,2])
  assert.ok(g.nodes.some(n=>n.name==='os.path' && n.kind==='external'))
})

test('unresolved, malformed and unsupported files never gain guessed edges', () => {
  const g = graph({'a.js':"import './x'; require('./missing'); import '#alias';", 'x.ts':'','x.js':'', 'broken.js':"import {",
    'notes.txt':"require('./x')", 'app.py':'from ...pkg import item'})
  assert.equal(g.edges.length,0)
  assert.equal(node(g,'a.js').unresolved.length,3)
  assert.ok(node(g,'broken.js').diagnostic)
  assert.equal(node(g,'notes.txt').language,'Other')
  assert.equal(node(g,'app.py').unresolved.length,1)
})

test('parallel references are grouped, directed cycles exclude their outgoing bridges, hubs count distinct edges', () => {
  const files={'a.js':"require('./b'); require('./b'); import './c';", 'b.js':"import './a'",'c.js':"import './c'"}
  for(let i=0;i<5;i++) files['leaf'+i+'.js']="import './a'"
  const g=graph(files)
  assert.ok(node(g,'a.js').hub)
  assert.equal(node(g,'a.js').incoming,6)
  assert.equal(g.edges.find(e=>e.source==='a.js' && e.target==='c.js').circular,false)
  assert.equal(g.edges.find(e=>e.source==='c.js').circular,true)
  assert.deepEqual(dependencyGraph([]),{nodes:[],edges:[]})
})
