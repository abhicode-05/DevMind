// This adapter has no network client. Entering or leaving it reloads the page
// so a demo can never inherit real repository state or call a paid provider.
const storageKey = 'devmind.showcase.v1'
export const showcase = import.meta.env?.MODE === 'showcase'
function restoreDemo() {
  if (typeof window === 'undefined') return false
  try {
    const data = JSON.parse(sessionStorage.getItem(storageKey))
    if (!data) return false
    if (Array.isArray(data.repos) && data.repos.length && data.repos.every(r =>
      r?.repo?.sample && Array.isArray(r.chats) && Array.isArray(r.reports)
    ) && Number.isInteger(data.count)) return true
  } catch { /* Recover from a partial or unavailable session. */ }
  try { sessionStorage.removeItem(storageKey) } catch { /* Storage is restricted. */ }
  return false
}
export const demoActive = restoreDemo()
const math = 'src/math_ops.py'
const main = 'src/index.py'
const files = {
  [math]: 'def add(left, right):\n    return left + right\n',
  [main]: 'from .math_ops import add\n\ndef total():\n    return add(4, 3)\n',
  'README.md': '# Number Lab\n\nA Python example of functions and relative imports.\n',
}
const base = 'bac106d48', head = 'f3dc4ae12'
const commits = [
  {sha:head, message:'Correct the addition operator', parents:[base], date:'2025-01-02T12:00:00Z'},
  {sha:base, message:'Introduce arithmetic helpers', parents:[], date:'2025-01-01T12:00:00Z'},
].map(row => ({...row,author:'DevMind demo',committer:'DevMind demo'}))

const save = data => sessionStorage.setItem(storageKey, JSON.stringify(data))
const read = () => JSON.parse(sessionStorage.getItem(storageKey))
const workspace = id => ({
  repo:{key:id,id,owner:'demo',sample:true,language:'Python',color:'amber',syncedCommit:head,demoBase:base,
    description:'Trace a Python import and investigate an arithmetic bug fix.'},
  chats:[{id:id + '-intro', title:'Workspace chat', messages:[]}], reports:[],
  job:{id:crypto.randomUUID(),kind:'import',status:'COMPLETED',progress:100},
})

export function startDemo(section = '') {
  try {
    save({repos:[workspace('number-lab')],count:0})
  } catch {
    window.alert('Allow session storage for this site to open the browser demo.')
    return
  }
  const suffix = ['chat','dependencies','compare'].includes(section) ? '/' + section : ''
  window.location.assign('/repos/demo/number-lab' + suffix)
}
function clearDemo() {
  sessionStorage.removeItem(storageKey)
  for (const id of ['number-lab','number-lab-copy']) sessionStorage.removeItem('devmind.chat.' + id)
}
export function exitDemo() {
  clearDemo()
  window.location.replace('/')
}

function consume(data) {
  if (data.count >= 30) throw Error('Demo limit reached. Exit the demo to clear this session.')
  data.count++
}

function report(tool, options) {
  const { selection, document, level } = options
  const scope = selection || {path:main,start:1,end:4}
  const selected = files[scope.path].split('\n').slice(scope.start-1,scope.end).join('\n')
  const isMath = scope.path === math
  const doc = {
    README:'Number Lab\n\nThis small Python package adds two values. The total function calls add(4, 3) and returns 7.',
    Architecture:'The entry point in src/index.py imports add from the sibling math_ops module. The helper has no imports.',
    Installation:'Use Python 3. From the project root, import total from src.index. No third-party runtime libraries are required.',
    API:'The public functions are add(left, right) and total(). There are no HTTP endpoints.',
    Function:isMath ? 'add(left, right) returns the sum of its two arguments.' : 'total() returns the result of add(4, 3).',
  }
  const title = {documentation:document,bugs:'Bug detection',tests:'Unit tests',complexity:'Complexity',explanation:'Explanation'}[tool]
  if (scope.path === 'README.md' && (tool !== 'documentation' || document === 'Function'))
    throw Error('Select one of the two Python modules for this demo.')
  const tests = isMath ? {
    normal:{description:'Two positive integers',code:'def test_sum():\n    assert add(3, 2) == 5'},
    edge:{description:'Additive inverse',code:'def test_zero():\n    assert add(-2, 2) == 0'},
    invalid:{description:'Incompatible operands',code:'def test_invalid():\n    with pytest.raises(TypeError):\n        add(None, 2)'},
  } : {
    normal:{description:'Verify the fixed result',code:'def test_total():\n    assert total() == 7'},
    edge:{description:'Repeated calls are independent',code:'def test_repeat():\n    assert total() == total()'},
    invalid:{description:'Extra argument',code:'def test_args():\n    with pytest.raises(TypeError):\n        total(1)'},
  }
  const explanation = isMath ? {
    beginner:'The function takes two values and returns their sum.',
    intermediate:'The + operator adds numbers but also concatenates strings. The function does not enforce numeric types.',
    advanced:'Python dispatches + through the operand types. The cost depends on their implementation and integer bit length.',
  } : {beginner:'The function asks add to combine 4 and 3.',intermediate:'The relative import resolves math_ops inside src. total delegates to add.',advanced:'The imported name is bound at module initialization. Replacing math_ops.add later will not rebind src.index.add.'}
  const result = {
    documentation:{markdown:'# '+doc[document]+(selection ? '\n\nSelected source\n\n~~~python\n'+selected+'\n~~~' : '')},
    tests:{framework:'Pytest',setup:'Import pytest and '+(isMath?'add from src.math_ops.':'total from src.index.'),...tests},
    bugs:{findings:isMath && selected.includes('left + right') ? [{line:2,severity:'low',
      explanation:'If the contract requires numbers, two strings concatenate instead of adding numerically.',
      fix:'Document the operand types and validate them if only numbers are allowed.'}] : []},
    complexity:{time:'O(1) for fixed-width numeric inputs. There are no loops or recursive calls.',
      space:'O(1) under the same assumption. Arbitrarily large integers require storage proportional to their size.'},
    explanation:{[level]:explanation[level]},
  }[tool]
  return {id:crypto.randomUUID(),title,createdAt:new Date().toISOString(),payload:{
    tool,provider:'mock',scope,option:document,result,static_checked:false,static_findings:[],
    evidence:[{path:scope.path,start_line:scope.start,end_line:scope.end}],
  }}
}

export const demoApi = {
  async me() { return {user:{id:'local-demo',username:'Demo',displayName:'Demo visitor'},providers:{offline:true}} },
  async logout() { clearDemo() },
  async repositories() { return read().repos.map(r=>r.repo) },
  async importRepository(value) {
    const data=read()
    if(value!==null || data.repos.length>=2) throw Error('This demo supports one additional sample. Open it from the dashboard.')
    const row=workspace('number-lab-copy')
    data.repos.push(row)
    save(data)
    return row.repo
  },
  async latestJob(key) { return [read().repos.find(r=>r.repo.key===key).job] },
  async startJob(key,kind) {
    const data=read()
    const job={id:crypto.randomUUID(),kind,status:'COMPLETED',progress:100}
    data.repos.find(r=>r.repo.key===key).job=job
    save(data)
    return job
  },
  async workspace(key) {
    const rows=read().repos.find(r=>r.repo.key===key).reports
    return {files,reports:rows.filter(r=>r.payload.tool!=='documentation').map(r=>({...r,summary:'Mock AI · '+r.payload.scope.path})),
      documents:rows.filter(r=>r.payload.tool==='documentation').map(r=>({...r,content:r.payload.result.markdown}))}
  },
  async sourceFile(_,path) { return {path,content:files[path]} },
  async dependencies() {
    return {nodes:Object.entries(files).map(([id,content])=>({id,fileId:id,kind:'file',name:id.split('/').pop(),
      lines:content.trimEnd().split('\n').length,language:id.endsWith('.py')?'Python':'Markdown',
      incoming:Number(id===math),outgoing:Number(id===main),exports:id===main?['total']:id===math?['add']:[]})),
    edges:[{source:main,target:math,kind:'internal',references:[{kind:'import',spec:'.math_ops',line:1}]}]}
  },
  async conversations(key) { return read().repos.find(r=>r.repo.key===key).chats },
  async createChat(key) {
    const data=read(), chats=data.repos.find(r=>r.repo.key===key).chats
    if(chats.length>=6) throw Error('The demo allows six conversations per sample.')
    const chat={id:crypto.randomUUID(),title:'Workspace chat',messages:[]}
    chats.push(chat)
    save(data)
    return chat
  },
  async messages(id) { return read().repos.flatMap(r=>r.chats).find(c=>c.id===id).messages },
  async toolHistory(key,tool,_,offset=0) {
    return read().repos.find(r=>r.repo.key===key).reports.filter(r=>r.payload.tool===tool).slice(offset,offset+21)
  },
  async generateReport(key,tool,options) {
    const data=read(), row=report(tool,options)
    consume(data)
    data.repos.find(r=>r.repo.key===key).reports.unshift(row)
    save(data)
    return row
  },
  async gitPage(_,kind,{page,base:from,target}) {
    if(kind!=='compare') return {more:false,items:page>1?[]:kind==='branches'?[{name:'main',sha:head}]:commits}
    const ahead=from===base && target===head
    return {status:ahead?'ahead':from===target?'identical':'behind',ahead:Number(ahead),behind:Number(!ahead && from!==target),
      mergeBase:ahead?base:target,files:ahead?[{path:math,status:'modified',additions:1,deletions:1,
        patch:'@@ -1,2 +1,2 @@\n def add(left, right):\n-    return left - right\n+    return left + right'}]:[]}
  },
  async gitAction() {
    const data=read()
    consume(data)
    save(data)
    return {provider:'mock',includedFiles:1,summary:'Mock AI · Replaced subtraction with addition.',
      functionality:'total() now returns 7 instead of 1.',risks:'Check callers that compensated for the old subtraction behavior.'}
  },
}

export async function demoTurn(key,id,body,signal,onEvent) {
  const data=read()
  consume(data)
  const chat=data.repos.find(r=>r.repo.key===key).chats.find(c=>c.id===id)
  const question=body.content || chat.messages.at(-2)?.content || ''
  const index=/depend|import|total|entry|caller/i.test(question) || body.path===main
  const test=/\btests?\b/i.test(question)
  const supported=test || index || /add|sum|function|math|explain|bug|number|project|code/i.test(question)
  const text=test ? 'A regression test should check that **add(3, 2)** returns **5**, not 1.' :
    index ? 'The entry module imports **add** from **math_ops**. Calling **total()** passes 4 and 3 to it and returns **7**.' :
    supported ? 'The **add(left, right)** helper returns the sum of its operands. In the previous revision it subtracted them.' :
    'The sample has insufficient evidence for that question. Try asking about add, total or their dependencies.'
  const answer={id:crypto.randomUUID(),role:'ASSISTANT',content:'Mock AI · offline preview\n\n'+text,
    citations:supported?[{path:index&&!test?main:math,start_line:1,end_line:index&&!test?4:2}]:[]}
  onEvent('status',{text:'Looking up sample code…'})
  for(const part of answer.content.match(/[\s\S]{1,24}/g)){
    await new Promise(resolve=>setTimeout(resolve,45))
    signal.throwIfAborted()
    onEvent('delta',{text:part})
  }
  const messages=body.regenerate?[answer]:[{id:crypto.randomUUID(),role:'USER',content:question},answer]
  chat.messages=[...chat.messages.filter(m=>m.id!==body.regenerate),...messages]
  if(chat.title==='Workspace chat') chat.title=question.slice(0,70)
  save(data)
  onEvent('done',{messages})
}
