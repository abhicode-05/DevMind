import React, { useEffect, useRef } from 'react'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api'
import 'monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution'
import 'monaco-editor/esm/vs/basic-languages/typescript/typescript.contribution'
import 'monaco-editor/esm/vs/basic-languages/python/python.contribution'
import 'monaco-editor/esm/vs/basic-languages/markdown/markdown.contribution'
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import { useApp } from '../state'

self.MonacoEnvironment = { getWorker: () => new EditorWorker() }
monaco.languages.register({ id: 'json' })
monaco.languages.setMonarchTokensProvider('json', {
  tokenizer: {
    root: [
      [/"(?:[^"\\]|\\.)*"(?=\s*:)/, 'key'],
      [/"(?:[^"\\]|\\.)*"/, 'string'],
      [/\b(?:true|false|null)\b/, 'keyword'],
      [/-?\d+(?:\.\d+)?/, 'number'],
    ],
  },
})
const languages = {
  ts: 'typescript',
  js: 'javascript',
  md: 'markdown',
  py: 'python',
  json: 'json',
}
export default function Editor({ path, value, start, end }) {
  const host = useRef(null),
    editor = useRef(null),
    { theme } = useApp()
  useEffect(() => {
    const instance = monaco.editor.create(host.current, {
      model: null,
      readOnly: true,
      domReadOnly: true,
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      lineHeight: 23,
      padding: { top: 18 },
      scrollBeyondLastLine: false,
      wordWrap: 'on',
      ariaLabel: 'Read-only source code',
      tabIndex: 0,
    })
    editor.current = instance
    return () => {
      instance.dispose()
      editor.current = null
    }
  }, [])
  useEffect(() => {
    const model = monaco.editor.createModel(
      value,
      languages[path.split('.').pop()] || 'plaintext',
    )
    editor.current.setModel(model)
    return () => model.dispose()
  }, [path, value])
  useEffect(() => {
    const instance = editor.current
    if (
      !Number.isInteger(start) ||
      start < 1 ||
      end < start ||
      end > instance.getModel().getLineCount()
    )
      return
    const range = new monaco.Range(
      start,
      1,
      end,
      instance.getModel().getLineMaxColumn(end),
    )
    const highlight = instance.createDecorationsCollection([
      { range, options: { isWholeLine: true, className: 'cited-line' } },
    ])
    instance.revealRangeInCenter(range)
    return () => highlight.clear()
  }, [path, value, start, end])
  useEffect(() => {
    monaco.editor.setTheme(theme === 'light' ? 'vs' : 'vs-dark')
  }, [theme])
  return <div className="editor" ref={host} />
}

export function PatchDiff({ path, hunk }) {
  const host = useRef(null)
  const { theme } = useApp()
  useEffect(() => {
    const language = languages[path.split('.').pop()] || 'plaintext'
    const original = monaco.editor.createModel(hunk.before.join('\n'), language)
    const modified = monaco.editor.createModel(hunk.after.join('\n'), language)
    const diff = monaco.editor.createDiffEditor(host.current, {
      readOnly: true,
      originalEditable: false,
      automaticLayout: true,
      renderSideBySide: true,
      useInlineViewWhenSpaceIsLimited: false,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      ignoreTrimWhitespace: false,
      renderIndicators: true,
      fontSize: 13,
    })
    diff.setModel({ original, modified })
    diff
      .getOriginalEditor()
      .updateOptions({ lineNumbers: (n) => String(hunk.oldLine + n - 1) })
    diff
      .getModifiedEditor()
      .updateOptions({ lineNumbers: (n) => String(hunk.newLine + n - 1) })
    return () => {
      diff.dispose()
      original.dispose()
      modified.dispose()
    }
  }, [path, hunk])
  useEffect(() => {
    monaco.editor.setTheme(theme === 'light' ? 'vs' : 'vs-dark')
  }, [theme])
  return (
    <div
      ref={host}
      aria-label="Side-by-side patch"
      style={{ height: 380, minWidth: 0 }}
    />
  )
}
