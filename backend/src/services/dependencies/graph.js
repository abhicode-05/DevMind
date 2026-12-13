import { parsers } from './parsers.js'
import { createResolvers } from './resolve.js'

// Iterative Kosaraju traversal keeps long import chains off the JS call stack.
function components(nodes, edges) {
  const forward = new Map(), reverse = new Map()
  for (const n of nodes) { forward.set(n.id, []); reverse.set(n.id, []) }
  for (const e of edges) { forward.get(e.source).push(e.target); reverse.get(e.target).push(e.source) }
  const seen = new Set(), order = []
  for (const {id} of nodes) {
    if (seen.has(id)) continue
    const stack = [[id, 0]]
    seen.add(id)
    while (stack.length) {
      const top = stack.at(-1), successors = forward.get(top[0])
      if (top[1] === successors.length) { order.push(stack.pop()[0]); continue }
      const next = successors[top[1]++]
      if (!seen.has(next)) { seen.add(next); stack.push([next, 0]) }
    }
  }
  const labels = new Map()
  for (const id of order.reverse()) {
    if (labels.has(id)) continue
    const stack = [id]
    labels.set(id, id)
    while (stack.length) {
      for (const next of reverse.get(stack.pop())) {
        if (!labels.has(next)) { labels.set(next, id); stack.push(next) }
      }
    }
  }
  return labels
}

export function dependencyGraph(rows) {
  const files = new Map(rows.map(row => [row.path, row]))
  const resolve = createResolvers(files)
  const nodes = new Map(), edges = new Map()
  for (const id of [...files.keys()].sort()) {
    const {content} = files.get(id), adapter = parsers.find(p => p.match.test(id))
    const n = { id, kind: 'file', language: adapter?.language || 'Other', lines: content.split('\n').length,
      exports: [], unresolved: [], incoming: 0, outgoing: 0, circular: false, hub: false }
    n.fileId = files.get(id).id
    nodes.set(id, n)
    if (!adapter) continue
    let parsed
    try { parsed = adapter.parse(id, content) }
    catch { n.diagnostic = 'Parser could not read this file'; continue }
    n.exports = parsed.exports
    for (const ref of parsed.refs) {
      const result = resolve[adapter.resolver](id, ref)
      if (result.reason) { n.unresolved.push({ ...ref, reason: result.reason }); continue }
      // NUL is forbidden in repository paths, so synthetic IDs cannot shadow a file.
      const target = result.file ?? '\0' + adapter.resolver + ':' + result.external
      if (result.external && !nodes.has(target))
        nodes.set(target, {id: target, name: result.external, kind: 'external', languages: [], incoming: 0, outgoing: 0})
      if (result.external) {
        const languages = nodes.get(target).languages
        if (!languages.includes(n.language)) languages.push(n.language)
      }
      const key = JSON.stringify([id, target])
      if (!edges.has(key)) edges.set(key, { source: id, target, kind: result.file ? 'internal' : 'external', references: [] })
      edges.get(key).references.push(ref)
    }
  }
  const allNodes = [...nodes.values()], allEdges = [...edges.values()]
  const labels = components(allNodes, allEdges)
  for (const edge of allEdges) {
    const from = nodes.get(edge.source), to = nodes.get(edge.target)
    from.outgoing++; to.incoming++
    edge.circular = labels.get(from.id) === labels.get(to.id)
    if (edge.circular) { from.circular = true; to.circular = true }
  }
  for (const n of allNodes) n.hub = n.kind === 'file' && n.incoming + n.outgoing >= 5
  return {nodes: allNodes, edges: allEdges}
}
