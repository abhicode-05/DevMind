import dagre from '@dagrejs/dagre'

const width = 196, height = 56
const flowId = id => 'node:' + encodeURIComponent(id)
const directory = n => n.kind === 'external' ? 'External modules' : n.id.includes('/') ? n.id.slice(0,n.id.lastIndexOf('/')) + '/' : './'

function place(items, edges) {
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'LR', nodesep: 20, ranksep: 52, marginx: 12, marginy: 16, ranker: 'longest-path' })
  g.setDefaultEdgeLabel(() => ({}))
  for (const item of items) g.setNode(item.id, {width: item.width, height: item.height})
  for (const [from, to] of edges) if (from !== to) g.setEdge(from,to)
  dagre.layout(g)
  for (const item of items) {
    const {x,y} = g.node(item.id)
    item.position = { x: x - item.width / 2, y: y - item.height / 2 }
  }
  return g.graph()
}

export function layoutGraph(graph, { search = '', language = '', focus = '', grouped = false, limit = 60, external = true }) {
  const query = search.trim().toLowerCase()
  const matches = graph.nodes.filter(n =>
    (external || n.kind !== 'external') && (!language || n.language === language || n.languages?.includes(language)) &&
    (!focus || (focus === 'unresolved' ? n.unresolved?.length : n[focus])) &&
    (!query || (n.name || n.id).toLowerCase().includes(query)))
  const slice = matches.slice(0, limit)
  const ids = new Set(slice.map(n => n.id))
  const links = graph.edges.filter(e => ids.has(e.source) && ids.has(e.target))
  const shown = links.slice(0, limit * 4)
  const nodes = slice.map(n => ({
    id: flowId(n.id), width, height, data: { label: n.name || n.id, file: n },
    position: {x:0,y:0}, sourcePosition: 'right', targetPosition: 'left',
    className: ['dep-node', n.kind, n.circular && 'circular', n.hub && 'hub', n.unresolved?.length && 'unresolved'].filter(Boolean).join(' '),
  }))
  const edges = shown.map(e => ({
    id: JSON.stringify([e.source,e.target]), source: flowId(e.source), target: flowId(e.target),
    markerEnd: { type: 'arrowclosed', color: e.circular ? '#d78868' : '#84968b' },
    style: {stroke: e.circular ? '#d78868' : '#84968b', strokeWidth:e.circular ? 2.5 : 1.4,
      strokeDasharray:e.kind === 'external' ? '6 4' : undefined},
  }))
  const parents = []
  if (nodes.length && grouped) {
    const groups = new Map(), ownership = new Map()
    for (const n of nodes) {
      const dir = directory(n.data.file), id = 'dir:' + encodeURIComponent(dir)
      if (!groups.has(id)) groups.set(id, { id, dir, members: [], links: [] })
      groups.get(id).members.push(n)
      ownership.set(n.id,id)
      n.parentId = id
    }
    const cross = []
    for (const e of edges) {
      const a = ownership.get(e.source), b = ownership.get(e.target)
      if (a === b) groups.get(a).links.push([e.source,e.target])
      else cross.push([a,b])
    }
    for (const {id, dir, members, links} of groups.values()) {
      const size = place(members,links)
      for (const n of members) n.position.y += 28
      parents.push({id, type:'default', className:'dep-directory', selectable:false,
        data:{label:dir}, width:size.width, height:size.height+30, position:{x:0,y:0}, zIndex:-1})
    }
    place(parents,cross)
  } else if (nodes.length) place(nodes,edges.map(e => [e.source,e.target]))
  return {nodes:[...parents,...nodes], edges, total:matches.length, visible:slice.length, eligibleEdges:links.length}
}
