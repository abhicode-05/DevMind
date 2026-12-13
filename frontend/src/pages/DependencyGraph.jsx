import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Background, Controls, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import './dependencies.css'
import { api, repoPath } from '../services/api'
import { layoutGraph } from '../services/dependencyLayout'
import { Empty, Loading } from '../components/ui'

function Details({file, repo, edges}) {
  const [preview,setPreview] = useState(null), [error,setError] = useState('')
  useEffect(() => {
    if (!file.fileId) return
    const controller = new AbortController()
    api.sourceFile(repo.key,file.fileId,controller.signal).then(row => {
      if (!controller.signal.aborted) setPreview(row.content)
    }).catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  },[repo.key,file.fileId])
  const source = repoPath(repo) + '/source?file=' + encodeURIComponent(file.id)
  return <aside className="dep-details" aria-label="Node details">
    <small>{file.kind === 'file' ? file.language : 'External module'}</small><h3>{file.name || file.id}</h3>
    <p>{file.incoming} incoming · {file.outgoing} outgoing{file.lines ? ' · ' + file.lines + ' lines' : ''}</p>
    {file.circular && <p>Circular dependency</p>}
    {file.hub && <p>Highly connected · at least five incident dependencies</p>}
    {file.diagnostic && <p role="alert">{file.diagnostic}</p>}
    {!!file.exports?.length && <p>Exports · {file.exports.join(', ')}</p>}
    {!!file.unresolved?.length && <details open><summary>Unresolved imports ({file.unresolved.length})</summary>
      <ul>{file.unresolved.map((r,i) => <li key={i}><Link to={source+'&start='+r.line+'&end='+r.line}>Line {r.line}</Link> · {r.spec ?? 'Computed reference'} {r.member} — {r.reason}</li>)}</ul></details>}
    <details><summary>Resolved references</summary><ul>{edges.filter(e => e.source === file.id || e.target === file.id).map(e =>
      <li key={JSON.stringify([e.source,e.target])}>{e.source === file.id ? 'To ' + (e.kind === 'external' ? e.references[0].spec : e.target) : 'From ' + e.source}
        {' · '}{e.references.map(r => r.kind + ' L' + r.line).join(', ')}</li>)}</ul></details>
    {file.kind === 'file' && <><Link className="button" to={source}>Open in source explorer</Link>
      {error ? <p role="alert">{error}</p> : preview === null ? <p>Loading source…</p> :
        <pre aria-label="Source preview">{preview.split('\n').slice(0,60).join('\n') || 'Empty file'}</pre>}</>}
  </aside>
}

function Canvas({graph,repo}) {
  const [search,setSearch] = useState(''), [language,setLanguage] = useState(''), [focus,setFocus] = useState('')
  const [external,setExternal] = useState(true), [grouped,setGrouped] = useState(false), [limit,setLimit] = useState(60)
  const [selected,select] = useState(null), [full,setFull] = useState(false), [error,setError] = useState('')
  const outer = useRef(null), { fitView } = useReactFlow()
  const view = useMemo(() => layoutGraph(graph,{search,language,focus,external,grouped,limit}),
    [graph,search,language,focus,external,grouped,limit])
  const file = view.nodes.find(n => n.data.file?.id === selected)?.data.file
  useEffect(() => {
    const frame = requestAnimationFrame(() => fitView({padding:0.15,maxZoom:1}))
    return () => cancelAnimationFrame(frame)
  },[view,fitView,full])
  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement === outer.current)
    document.addEventListener('fullscreenchange',changed)
    return () => document.removeEventListener('fullscreenchange',changed)
  },[])
  const filter = setter => e => { setter(e.target.value); setLimit(60) }
  async function fullscreen() {
    try { if (full) await document.exitFullscreen(); else await outer.current.requestFullscreen() }
    catch { setError('Fullscreen is unavailable in this browser.') }
  }
  return <section ref={outer} className="panel dep-view">
    <header><div><h2>Dependency graph</h2><p>Arrows point from each file to the modules it imports.</p></div>
      <button onClick={fullscreen}>{full ? 'Exit fullscreen' : 'Fullscreen'}</button></header>
    <div className="dep-filters">
      <input aria-label="Search files and modules" type="search" placeholder="Search files and modules" value={search} onChange={filter(setSearch)}/>
      <select aria-label="Language" value={language} onChange={filter(setLanguage)}><option value="">All languages</option>
        {[...new Set(graph.nodes.filter(n => n.kind === 'file').map(n => n.language))].sort().map(l => <option key={l}>{l}</option>)}</select>
      <select aria-label="Dependency focus" value={focus} onChange={filter(setFocus)}><option value="">All files</option><option value="circular">Circular dependencies</option>
        <option value="hub">Highly connected</option><option value="unresolved">Unresolved imports</option></select>
      <label><input type="checkbox" checked={external} onChange={e=>setExternal(e.target.checked)}/> External modules</label>
      <label><input type="checkbox" checked={grouped} onChange={e=>setGrouped(e.target.checked)}/> Group directories</label>
    </div>
    <div className="dep-stage"><div className="dep-canvas">
      {view.visible ? <ReactFlow nodes={view.nodes} edges={view.edges} fitView minZoom={0.03} maxZoom={4}
        nodesDraggable={false} nodesConnectable={false} edgesReconnectable={false} deleteKeyCode={null}
        onlyRenderVisibleElements onPaneClick={()=>select(null)} onNodeClick={(_,n)=>{if(n.data.file) select(n.data.file.id)}} >
        <Background/><Controls showInteractive={false}/><MiniMap pannable zoomable nodeColor={n=>n.data.file?.circular ? '#d78868' : n.data.file?.kind === 'external' ? '#a28ec1' : '#769b85'}/>
      </ReactFlow> : <Empty title={graph.nodes.length ? 'No matching nodes' : 'No repository files yet'}/>}
    </div>{file && <Details key={file.id} file={file} edges={graph.edges} repo={repo}/>}</div>
    <footer><span>{view.visible} of {view.total} nodes · {view.edges.length} of {view.eligibleEdges} visible connections</span>
      {(view.visible < view.total || view.edges.length < view.eligibleEdges) && <button onClick={()=>setLimit(n=>n+60)}>Show more</button>}
      <span className="dep-legend">Dashed · external　 Orange · cycle　 Double border · hub　 Gold dot · unresolved</span></footer>
    {error && <p role="alert">{error}</p>}
  </section>
}

export default function DependencyGraph({repo}) {
  const [graph,setGraph] = useState(null), [error,setError] = useState(''), [attempt,retry] = useState(0)
  useEffect(()=>{
    const controller = new AbortController()
    setError('')
    api.dependencies(repo.key,controller.signal).then(data=>{if(!controller.signal.aborted) setGraph(data)})
      .catch(err=>{if(!controller.signal.aborted) setError(err.message)})
    return ()=>controller.abort()
  },[repo.key,attempt])
  if (error) return <Empty title={error}><button onClick={()=>retry(n=>n+1)}>Retry</button></Empty>
  return graph ? <ReactFlowProvider><Canvas graph={graph} repo={repo}/></ReactFlowProvider> : <Loading/>
}
