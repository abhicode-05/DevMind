import React, { useRef, useState } from 'react'
import Markdown from 'react-markdown'
import sanitize from 'rehype-sanitize'
import rehypeHighlight from 'rehype-highlight'
import { Link } from 'react-router-dom'
import { Copy, FileCode2 } from 'lucide-react'
import { repoPath } from '../services/api'

function CodeBlock({ children }) {
  const ref = useRef(null),
    [status, setStatus] = useState('Copy code')
  async function copy() {
    try {
      await navigator.clipboard.writeText(ref.current.textContent)
      setStatus('Copied')
    } catch {
      setStatus('Copy unavailable')
    }
  }
  return (
    <div className="code-block">
      <button type="button" onClick={copy}>
        <Copy size={12} />
        {status}
      </button>
      <pre ref={ref}>{children}</pre>
    </div>
  )
}
const components = {
  pre: CodeBlock,
  img: () => null,
  a: ({ children, href }) => /^https:\/\//i.test(href || '') ? (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ) : <span>{children}</span>,
}
export default function ChatMessage({ message, repo, files }) {
  const assistant = message.role === 'ASSISTANT'
  // Older turns stored references as trailing text in the answer.
  const citations =
    message.citations ??
    Array.from(
      message.content.matchAll(/^\[\d+\] (.+):(\d+)-(\d+) \(([^)]+)\)$/gm),
      (m) => ({ path: m[1], start_line: Number(m[2]), end_line: Number(m[3]) }),
    )
  return (
    <article className="message">
      <b>{assistant ? 'DevMind' : 'You'}</b>
      {assistant ? (
        <Markdown
          skipHtml
          rehypePlugins={[sanitize,rehypeHighlight]}
          components={components}
        >
          {message.content}
        </Markdown>
      ) : (
        <p>{message.content}</p>
      )}
      {citations.map((c, i) => {
        const lines = Object.hasOwn(files, c.path)
          ? files[c.path].split('\n')
          : null
        const valid =
          lines &&
          c.end_line <= lines.length &&
          (!c.quote ||
            lines
              .slice(c.start_line - 1, c.end_line)
              .join('\n')
              .includes(c.quote.trimEnd()))
        const label = c.path + ':' + c.start_line + '–' + c.end_line
        return valid ? (
          <Link
            className="citation"
            key={i}
            to={
              repoPath(repo) +
              '/source?' +
              new URLSearchParams({
                file: c.path,
                start: c.start_line,
                end: c.end_line,
              })
            }
          >
            <FileCode2 size={13} />
            {label}
          </Link>
        ) : (
          <small key={i}>{label} · Source changed</small>
        )
      })}
    </article>
  )
}
