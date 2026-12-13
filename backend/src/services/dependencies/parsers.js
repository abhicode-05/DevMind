import { parse } from '@babel/parser'
import traversal from '@babel/traverse'
import { parser as python } from '@lezer/python'
import postcss from 'postcss'
import cssValue from 'postcss-value-parser'

function javascript(path, content) {
  const ast = parse(content, { sourceType: 'unambiguous', createImportExpressions: true,
    plugins: [...(/\.(?:tsx?|[mc]ts)$/.test(path) ? ['typescript'] : []),
      ...(/\.(jsx?|tsx|[mc]js)$/.test(path) ? ['jsx'] : []), 'decorators-legacy'] })
  const refs = [], exports = new Set()
  function reference(node, literal, kind) {
    refs.push({ spec: literal?.type === 'StringLiteral' ? literal.value : null, kind, line: node.loc.start.line })
  }
  traversal.default(ast, {
    ImportDeclaration({node}) { reference(node, node.source, 'import') },
    ExportDefaultDeclaration() { exports.add('default') },
    ExportNamedDeclaration(p) {
      const {node} = p
      if (node.source) reference(node, node.source, 're-export')
      for (const s of node.specifiers) exports.add(s.exported.name ?? s.exported.value)
      if (node.declaration) {
        const declared = p.get('declaration')
        for (const name of Object.keys(declared.getOuterBindingIdentifiers())) exports.add(name)
        if (node.declaration.id?.name) exports.add(node.declaration.id.name)
      }
    },
    ExportAllDeclaration({node}) { exports.add('*'); reference(node, node.source, 're-export') },
    ImportExpression({node}) { reference(node, node.source, 'dynamic import') },
    TSImportEqualsDeclaration({node}) {
      if (node.moduleReference.type === 'TSExternalModuleReference') reference(node, node.moduleReference.expression, 'import')
    },
    TSImportType({node}) { reference(node, node.argument, 'type import') },
    CallExpression({node, scope}) {
      if (node.callee.type === 'Identifier' && node.callee.name === 'require' && !scope.getBinding('require'))
        reference(node, node.arguments[0], 'require')
    },
    AssignmentExpression({node, scope}) {
      const left = node.left
      if (left.type !== 'MemberExpression' || left.computed) return
      const obj = left.object
      if (obj.type === 'Identifier' && obj.name === 'exports' && !scope.getBinding('exports')) exports.add(left.property.name)
      if (scope.getBinding('module')) return
      if (obj.type === 'Identifier' && obj.name === 'module' && left.property.name === 'exports') exports.add('module.exports')
      if (obj.type === 'MemberExpression' && !obj.computed && obj.object.name === 'module' && obj.property.name === 'exports')
        exports.add(left.property.name)
    },
  })
  return { refs, exports: [...exports].sort() }
}

function parsePython(path, content) {
  const tree = python.parse(content), refs = [], names = new Set()
  let declared = null
  const starts = [0]
  for (let i = 0; i < content.length; i++) if (content[i] === '\n') starts.push(i + 1)
  function lineAt(offset) {
    let lo = 0, hi = starts.length
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (starts[mid] <= offset) lo = mid + 1; else hi = mid }
    return lo
  }
  const text = n => content.slice(n.from, n.to)
  tree.iterate({ enter(ref) {
    if (ref.type.isError) throw new SyntaxError('Incomplete Python syntax')
    const n = ref.node
    if (n.name === 'ImportStatement') {
      const tokens = []
      for (let c = n.firstChild; c; c = c.nextSibling)
        if (!['(', ')', 'Comment'].includes(c.name)) tokens.push(text(c))
      const pivot = tokens.indexOf('import'), from = tokens[0] === 'from'
      const base = tokens.slice(1, pivot).join('')
      for (const item of tokens.slice(pivot + 1).join(' ').split(',')) {
        const name = item.trim().split(/\s+as\s+/)[0].replace(/\s/g, '')
        if (name) refs.push({ spec: from ? base : name, member: from ? name : null, kind: 'import', line: lineAt(n.from) })
      }
    }
    const parent = n.parent?.name === 'DecoratedStatement' ? n.parent.parent : n.parent
    if (parent?.name !== 'Script') return
    if (['FunctionDefinition','ClassDefinition','AssignStatement'].includes(n.name)) {
      const variable = n.firstChild?.name === 'VariableName' ? n.firstChild : n.getChild('VariableName')
      if (variable && !text(variable).startsWith('_')) names.add(text(variable))
      if (n.name === 'AssignStatement' && variable && text(variable) === '__all__') {
        const array = n.getChild('ArrayExpression') || n.getChild('TupleExpression')
        if (array) {
          const items = []
          let literal = true
          for (let c = array.firstChild; c; c = c.nextSibling) {
            if (['[',']','(',')',',','Comment'].includes(c.name)) continue
            const match = /^(['"])([\w]+)\1$/.exec(text(c))
            if (!match) literal = false
            else items.push(match[2])
          }
          if (literal) declared = items
        }
      }
    }
  } })
  return { refs, exports: (declared || [...names]).sort() }
}

// Adapters produce module references and public names without executing source.
function stylesheet(path, content) {
  const refs = []
  postcss.parse(content, { from: undefined }).walkAtRules(/^import$/i, rule => {
    const first = cssValue(rule.params).nodes.find(n => !['space','comment'].includes(n.type))
    let spec = null
    if (first?.type === 'string') spec = first.value
    if (first?.type === 'function' && first.value.toLowerCase() === 'url') {
      const args = first.nodes.filter(n => n.type !== 'space' && n.type !== 'comment')
      if (args.length === 1 && ['string','word'].includes(args[0].type)) spec = args[0].value
    }
    refs.push({ spec, line: rule.source.start.line, kind:'CSS import' })
  })
  return { refs, exports: [] }
}

export const parsers = [
  { language: 'CSS', match: /\.css$/i, parse: stylesheet, resolver: 'css' },
  { language: 'JavaScript', match: /\.(js|jsx|cjs|mjs)$/i, parse: javascript, resolver: 'js' },
  { language: 'TypeScript', match: /\.(ts|tsx|cts|mts)$/i, parse: javascript, resolver: 'js' },
  { language: 'Python', match: /\.pyi?$/i, parse: parsePython, resolver: 'py' },
]
