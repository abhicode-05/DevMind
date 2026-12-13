import React, { useEffect, useState } from 'react'
import Markdown from 'react-markdown'
import sanitize from 'rehype-sanitize'
import './tools.css'
import { Copy, Download } from 'lucide-react'
import { api } from '../services/api'
import { toolNames, reportMarkdown } from '../services/report'
export { toolNames }

const documentTypes = ['README', 'Architecture', 'Installation', 'API', 'Function']
const levels = ['beginner', 'intermediate', 'advanced']
const lineCount = text => text.split('\n').length

export default function DeveloperTool({ tool, repo, files, initialPath, initialStart, initialEnd }) {
  const [path, setPath] = useState(initialPath || '')
  const [start, setStart] = useState(Number(initialStart) || 1)
  const [end, setEnd] = useState(Number(initialEnd) || Math.min(40, lineCount(files[path] || '')))
  const [documentType, setDocumentType] = useState('README')
  const [level, setLevel] = useState('intermediate')
  const [whole, setWhole] = useState(tool === 'documentation')
  const [rows, setRows] = useState([]), [active, setActive] = useState('')
  const [more,setMore] = useState(false)
  const [busy, setBusy] = useState(true), [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0), [notice, setNotice] = useState('')
  const selected = !whole || documentType === 'Function'
  const lines = (files[path] || '').split('\n')
  const preview = lines.slice(start - 1, end).join('\n')
  const report = rows.find(row => row.id === active)
  const markdown = report ? reportMarkdown(report) : ''
  useEffect(() => {
    const controller = new AbortController()
    setBusy(true)
    setError('')
    api.toolHistory(repo.key, tool, controller.signal).then(history => {
      if (!controller.signal.aborted) {
        setRows(history.slice(0,20))
        setMore(history.length>20)
        setActive(history[0]?.id || '')
      }
    }).catch(err => { if (!controller.signal.aborted) setError(err.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [repo.key, tool, attempt])

  async function loadOlder() {
    setBusy(true)
    try {
      const history = await api.toolHistory(repo.key,tool,undefined,rows.length)
      setMore(history.length>20)
      setRows(previous => [...previous,...history.slice(0,20).filter(item=>!previous.some(row=>row.id===item.id))])
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  async function generate(event) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    setError('')
    const options = {}
    if (selected) options.selection = { path, start: Number(start), end: Number(end) }
    if (tool === 'documentation') options.document = documentType
    if (tool === 'explanation') options.level = level
    try {
      const row = await api.generateReport(repo.key, tool, options)
      setRows(previous => [row, ...previous])
      setActive(row.id)
      setNotice('Report saved.')
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(markdown); setNotice('Markdown copied.') }
    catch { setError('Clipboard access failed. Use Export Markdown to save a copy.') }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = report.payload.option === 'README' ? 'README.md' : tool + '-' + report.id + '.md'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return <section className="tool-layout">
    <form onSubmit={generate} className="panel pad tool-controls">
      <h2>{toolNames[tool]}</h2>
      {tool === 'documentation' && <>
        <label>Document type<select value={documentType} onChange={e => setDocumentType(e.target.value)}>
          {documentTypes.map(type => <option key={type}>{type}</option>)}</select></label>
        {documentType !== 'Function' && <label>Scope<select value={whole ? 'repository' : 'selection'} onChange={e => setWhole(e.target.value === 'repository')}>
          <option value="repository">Repository</option><option value="selection">Source selection</option></select></label>}
      </>}
      {tool === 'explanation' && <label>Experience level<select value={level} onChange={e => setLevel(e.target.value)}>
        {levels.map(value => <option key={value}>{value}</option>)}</select></label>}
      {selected && <>
        <label>Source file<select value={path} onChange={e => {
          setPath(e.target.value); setStart(1); setEnd(Math.min(40, lineCount(files[e.target.value])))
        }}>{Object.keys(files).map(file => <option key={file}>{file}</option>)}</select></label>
        <div className="tool-range">{[['First line', start, setStart], ['Last line', end, setEnd]].map(([label, value, update]) =>
          <label key={label}>{label}<input type="number" min={label === 'Last line' ? start : 1} max={lines.length}
            required value={value} onChange={e => update(e.target.value)} /></label>)}</div>
        {preview && <details><summary>Preview selected lines</summary><pre>{preview}</pre></details>}
      </>}
      {!Object.keys(files).length && <p>Add repository files to generate a report.</p>}
      <button className="button" disabled={busy || !Object.keys(files).length || (selected && !preview.trim())}>Generate report</button>
      {busy && <small role="status">Working…</small>}
      {error && <p role="alert">{error} <button type="button" onClick={() => setAttempt(n => n + 1)}>Reload history</button></p>}
    </form>
    <article className="panel pad tool-result">
      <h2>Saved reports</h2>
      {more && <button onClick={loadOlder} disabled={busy}>Load older reports</button>}
      {report ? <>
        <label>Report<select value={active} onChange={e => { setActive(e.target.value); setNotice('') }}>
          {rows.map(row => <option key={row.id} value={row.id}>{row.title} · {new Date(row.createdAt).toLocaleString()}</option>)}</select></label>
        <div className="tool-actions"><button onClick={copy}><Copy size={15}/> Copy Markdown</button>
          <button onClick={download}><Download size={15}/> Export Markdown</button></div>
        <small role="status">{notice}</small>
        <div className="report-body"><Markdown skipHtml rehypePlugins={[sanitize]} components={{img: () => null, a: ({children}) => <span>{children}</span>}}>{markdown}</Markdown></div>
      </> : !busy && <p>No saved reports for this tool yet.</p>}
    </article>
  </section>
}
