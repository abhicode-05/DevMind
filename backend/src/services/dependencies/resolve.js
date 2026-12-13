import { posix as path } from 'node:path'
import { isBuiltin } from 'node:module'

const jsExtensions = ['.js','.jsx','.mjs','.cjs','.ts','.tsx','.mts','.cts','.json']
const pythonLibrary = new Set('abc argparse ast asyncio base64 builtins collections concurrent contextlib copy csv dataclasses datetime decimal enum functools hashlib http importlib inspect io itertools json logging math multiprocessing operator os pathlib pickle platform queue random re shutil socket sqlite3 statistics string subprocess sys tempfile threading time typing unittest urllib uuid warnings xml'.split(' '))
const unresolved = reason => ({ reason })
const internal = file => ({ file })
const external = name => ({ external: name })

export function createResolvers(files) {
  const manifests = new Map(), localPackages = new Set(), pythonDeps = new Set(), configs = new Map()
  for (const [name, file] of files) {
    if (['tsconfig.json','jsconfig.json'].includes(path.basename(name))) {
      try {
        const options = JSON.parse(file.content).compilerOptions || {}
        configs.set(path.dirname(name), options)
      } catch { /* Only explicit JSON path mappings are supported. */ }
    }
    if (path.basename(name) === 'package.json') {
      try {
        const value = JSON.parse(file.content)
        manifests.set(path.dirname(name), new Set(['dependencies','peerDependencies','optionalDependencies','devDependencies']
          .flatMap(k => Object.keys(value[k] || {}))))
        if (value.name) localPackages.add(value.name)
      } catch { /* An unreadable manifest supplies no package evidence. */ }
    }
    if (name === 'requirements.txt') for (const line of file.content.split('\n')) {
      const match = /^\s*([a-zA-Z_]\w*)\s*(?:[=~!<>;[#]|$)/.exec(line.trim())
      if (match) pythonDeps.add(match[1])
    }
  }

  function choose(candidates) {
    const matches = [...new Set(candidates.filter(p => files.has(p)))]
    if (matches.length === 1) return internal(matches[0])
    return unresolved(matches.length ? 'Multiple matching files' : 'Target file was not found')
  }

  function jsFile(base) {
      if (files.has(base)) return internal(base)
      const ext = path.extname(base)
      if (ext) {
        const replacements = { '.js':['.ts','.tsx'], '.mjs':['.mts'], '.cjs':['.cts'], '.jsx':['.tsx'] }
        return choose((replacements[ext] || []).map(suffix => base.slice(0, -ext.length) + suffix))
      }
      return choose(jsExtensions.flatMap(ext => [base + ext, path.join(base, 'index' + ext)]))
  }

  function js(importer, {spec}) {
    if (spec === null) return unresolved('Computed module specifier')
    if (/^\.{1,2}(\/|$)/.test(spec)) return jsFile(path.join(path.dirname(importer), spec))
    let dir = path.dirname(importer)
    for (;;) {
      if (configs.has(dir)) {
        const options = configs.get(dir), paths = options.paths || {}
        const keys = Object.keys(paths).filter(key => {
          const [prefix,suffix] = key.split('*')
          return key === spec || (suffix !== undefined && spec.startsWith(prefix) && spec.endsWith(suffix))
        }).sort((a,b) => Number(b === spec) - Number(a === spec) || b.split('*')[0].length - a.split('*')[0].length)
        if (keys.length) {
          const key = keys[0], [prefix,suffix] = key.split('*')
          const middle = suffix === undefined ? '' : spec.slice(prefix.length, spec.length - suffix.length)
          const targets = paths[key]
          if (Array.isArray(targets)) for (const target of targets) {
            if (typeof target !== 'string' || typeof (options.baseUrl ?? '.') !== 'string') continue
            const resolved = jsFile(path.join(dir,options.baseUrl ?? '.',target.replace('*', () => middle)))
            if (resolved.file || resolved.reason === 'Multiple matching files') return resolved
          }
          return unresolved('Path alias target was not found')
        }
        if (typeof options.baseUrl === 'string') {
          const resolved = jsFile(path.join(dir,options.baseUrl,spec))
          if (resolved.file || resolved.reason === 'Multiple matching files') return resolved
        }
        break
      }
      if (dir === '.') break
      dir = path.dirname(dir)
    }
    if (isBuiltin(spec)) return external(spec)
    const pkg = spec.startsWith('@') ? spec.split('/').slice(0,2).join('/') : spec.split('/')[0]
    if (localPackages.has(pkg)) return unresolved('Workspace package entry point requires resolution')
    let directory = path.dirname(importer)
    for (;;) {
      if (manifests.has(directory)) {
        if (manifests.get(directory).has(pkg)) return external(pkg)
        break
      }
      if (directory === '.') break
      directory = path.dirname(directory)
    }
    return unresolved('No matching file or declared package')
  }

  function py(importer, {spec, member}) {
    const dots = spec.match(/^\.+/)?.[0].length || 0
    const parts = dots ? importer.split('/').slice(0,-1) : []
    if (dots > parts.length) return unresolved('Relative import above package root')
    if (dots > 1) parts.splice(parts.length - dots + 1)
    const suffix = spec.slice(dots).replaceAll('.', '/')
    const base = [...parts, suffix].filter(Boolean).join('/')
    const candidates = name => [name + '.py', name + '/__init__.py']
    const root = spec.split('.')[0]
    const found = choose(candidates(base))
    // A from-import can name a package attribute. Infer a child module only
    // for namespace packages or empty initializers with no competing bindings.
    if (member && member !== '*' && (!files.has(base + '.py')) &&
        (!files.has(base + '/__init__.py') || !files.get(base + '/__init__.py').content.trim())) {
      const child = choose(candidates(base + '/' + member))
      if (child.file) return child
    }
    if (member && !suffix && found.file === importer)
      return unresolved('Package member could not be identified as a module')
    if (found.file || found.reason === 'Multiple matching files') return found
    if (!dots && !roots.has(root) && (pythonLibrary.has(root) || pythonDeps.has(root))) return external(spec)
    return unresolved('Python module could not be resolved from the repository root')
  }
  const roots = new Set([...files.keys()].map(p => p.split('/')[0].replace(/\.py$/, '')))
  function css(importer, {spec}) {
    if (!spec || /^(?:[\w+.-]+:|\/|#)/.test(spec)) return unresolved('Non-local stylesheet reference')
    return choose([path.join(path.dirname(importer),spec)])
  }
  return { js, py, css }
}
