import { createHash } from 'node:crypto'
import { HttpError } from '../middleware/http.js'

const original = 'def add(left, right):\n    return left - right\n'
const corrected = 'def add(left, right):\n    return left + right\n'
const sha = text => createHash('sha1').update(text).digest('hex')
const base = sha(original)
const target = sha(corrected)
const files = {
  'src/math_ops.py': corrected,
  'src/index.py': 'from .math_ops import add\n\ndef total():\n    return add(4, 3)\n',
  'README.md': '# Number Lab\n\nA Python example for learning how functions and imports work.\n',
}
const commits = [
  {sha:target, message:'Correct the addition operator', date:'2025-01-02T12:00:00Z', parents:[base]},
  {sha:base, message:'Introduce arithmetic helpers', date:'2025-01-01T12:00:00Z', parents:[]},
].map(c=>({...c,author:'DevMind demo',committer:'DevMind demo'}))

export const sampleEnabled = () => process.env.NODE_ENV === 'development' &&
  process.env.ENABLE_DEMO_LOGIN === 'true' && (process.env.AI_PROVIDER || 'mock') === 'mock'

export function isOfflineSample(repo) {
  return repo.sample && repo.owner === 'offline-demo'
}

export function sampleSnapshot(repo) {
  if (!sampleEnabled()) throw new HttpError(403,'Offline demo is disabled.')
  return {head:target,files:Object.entries(files).map(([path,content])=>({
    repositoryId:repo.id,path,content,commitSha:target,
  }))}
}

export const sampleHistory = {
  list(kind,page,branch) {
    if (branch && branch !== 'main') throw new HttpError(404,'Unknown sample branch.')
    const items = kind === 'branches' ? [{name:'main',sha:target}] : commits
    return {page,more:false,items:page===1 ? items : []}
  },
  compare(from,to) {
    if (![from,to].every(id=>id===base || id===target)) throw new HttpError(404,'Unknown sample commit.')
    const ahead = from===base && to===target
    return {base:from,target:to,mergeBase:ahead?from:to,status:ahead?'ahead':from===to?'identical':'behind',
      ahead:Number(ahead),behind:Number(!ahead && from!==to),fileLimit:false,incomplete:false,
      files:ahead?[{path:'src/math_ops.py',status:'modified',additions:1,deletions:1,incomplete:false,
        patch:'@@ -1,2 +1,2 @@\n def add(left, right):\n-    return left - right\n+    return left + right'}]:[]}
  },
}
