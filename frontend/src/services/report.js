const names = {
  documentation: 'Documentation generator', bugs: 'Bug detection', complexity: 'Complexity analyzer',
  tests: 'Unit test generator', explanation: 'Code explanation',
}
export const toolNames = Object.freeze(names)

function fenced(code, language) {
  const fence = '`'.repeat(Math.max(3, ...(code.match(/`+/g) || []).map(run => run.length + 1)))
  return [fence + language, code, fence].join('\n')
}

export function reportMarkdown({ title, payload }) {
  const { tool, provider, result, scope, evidence } = payload
  const parts = tool === 'documentation' ? [result.markdown] : ['# ' + title]
  const origin = provider === 'mock' ? 'Mock AI · offline preview' : 'AI-generated suggestion'
  function findings(items) {
    for (const f of items) parts.push('### ' + f.severity.toUpperCase() + ' · ' + scope.path + ':' + f.line,
      f.explanation, '**Suggested fix** — ' + f.fix)
  }
  if (tool === 'bugs') {
    parts.push('## Confirmed static-analysis findings')
    if (!payload.static_checked) parts.push('Python syntax checks were unavailable for this selection.')
    else if (!payload.static_findings.length) parts.push('The configured syntax checks found no matches.')
    findings(payload.static_findings)
    parts.push('## ' + origin)
    if (!result.findings.length) parts.push('No additional findings.')
    findings(result.findings)
  } else if (tool === 'tests') {
    parts.push('## ' + origin + ' · ' + result.framework, result.setup)
    const language = { pytest: 'python', jest: 'javascript', junit: 'java' }[result.framework.toLowerCase()] || ''
    for (const key of ['normal', 'edge', 'invalid']) {
      parts.push('## ' + key[0].toUpperCase() + key.slice(1) + ' case', result[key].description)
      if (result[key].code) parts.push(fenced(result[key].code, language))
    }
  } else if (tool !== 'documentation') {
    parts.push('## ' + origin)
    for (const [key, value] of Object.entries(result)) parts.push('### ' + key[0].toUpperCase() + key.slice(1), value)
  } else parts.push('---', origin)
  parts.push('## Source evidence', ...evidence.map(e => '- ' + e.path + ':' + e.start_line + '–' + e.end_line))
  return parts.join('\n\n') + '\n'
}
