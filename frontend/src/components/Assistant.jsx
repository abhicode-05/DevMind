import React, { useEffect, useRef, useState } from 'react'
import { ArrowUp, Plus, RotateCcw, Sparkles, Square } from 'lucide-react'
import { api } from '../services/api'
import { streamTurn } from '../services/chat'
import ChatMessage from './ChatMessage'

export default function Assistant({ repo, path, files }) {
  const [chats, setChats] = useState([]),
    [chat, setChat] = useState('')
  const [messages, setMessages] = useState([]),
    [input, setInput] = useState('')
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [attempt, retry] = useState(0)
  const [draft, setDraft] = useState(null),
    [status, setStatus] = useState('')
  const active = useRef(null),
    end = useRef(null)
  const storageKey = 'devmind.chat.' + repo.key

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    api
      .conversations(repo.key, controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return
        setChats(list)
        const previous = sessionStorage.getItem(storageKey)
        const id = list.find((c) => c.id === previous)?.id || list[0]?.id || ''
        setChat(id)
        if (!id) setLoading(false)
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err.message)
          setLoading(false)
        }
      })
    return () => {
      controller.abort()
      active.current?.abort()
    }
  }, [repo.key, storageKey, attempt])

  useEffect(() => {
    if (!chat) return
    const controller = new AbortController()
    sessionStorage.setItem(storageKey, chat)
    setLoading(true)
    setError('')
    setMessages([])
    api
      .messages(chat, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) {
          setMessages(rows)
          setLoading(false)
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err.message)
          setLoading(false)
        }
      })
    return () => controller.abort()
  }, [chat, attempt, storageKey])

  useEffect(() => {
    if (draft || messages.length)
      end.current?.scrollIntoView({ block: 'nearest' })
  }, [draft, messages])
  async function newChat() {
    setError('')
    setLoading(true)
    try {
      const row = await api.createChat(repo.key)
      setChats((list) => [...list, row])
      setChat(row.id)
      setInput('')
      setStatus('')
    } catch (err) {
      setError(err.message)
      setLoading(false)
    }
  }
  async function ask(text, regenerate, sourcePath) {
    if (active.current || !chat || loading || (!regenerate && !text.trim()))
      return
    const controller = new AbortController()
    active.current = controller
    setError('')
    setStatus('Connecting…')
    setDraft({ question: regenerate ? '' : text, answer: '', regenerate })
    try {
      await streamTurn(
        repo.key,
        chat,
        regenerate
          ? { regenerate }
          : { content: text.trim(), path: sourcePath },
        controller.signal,
        (event, data) => {
          if (controller.signal.aborted) return
          if (event === 'status') setStatus(data.text)
          if (event === 'delta')
            setDraft((d) => d && { ...d, answer: d.answer + data.text })
          if (event === 'done') {
            setMessages((rows) => [
              ...rows.filter((m) => m.id !== regenerate),
              ...data.messages,
            ])
            if (!messages.length)
              setChats((list) =>
                list.map((c) =>
                  c.id === chat && c.title === 'Workspace chat'
                    ? { ...c, title: text.slice(0, 70) }
                    : c,
                ),
              )
            setInput('')
            setStatus('')
          }
        },
      )
    } catch (err) {
      if (controller.signal.aborted) setStatus('Generation stopped.')
      else {
        setError(err.message)
        setStatus('')
      }
    } finally {
      active.current = null
      setDraft(null)
    }
  }
  const latest = messages.at(-1)
  return (
    <section className="assistant panel">
      <div className="pane-title">
        <Sparkles size={16} />
        AI assistant
      </div>
      <div className="chat-picker">
        <select
          aria-label="Conversation"
          value={chat}
          disabled={!!draft || loading}
          onChange={(e) => {
            setLoading(true)
            setChat(e.target.value)
            setStatus('')
            setInput('')
          }}
        >
          {!chat && <option value="">Choose a conversation</option>}
          {chats.map((c, i) => (
            <option key={c.id} value={c.id}>
              {c.title === 'Workspace chat'
                ? 'Conversation ' + (i + 1)
                : c.title}
            </option>
          ))}
        </select>
        <button
          className="icon-btn"
          aria-label="New conversation"
          disabled={!!draft || loading}
          onClick={newChat}
        >
          <Plus size={17} />
        </button>
      </div>
      <div className="conversation">
        {error && (
          <p role="alert">
            {error}{' '}
            <button onClick={() => retry((n) => n + 1)}>Reload history</button>
          </p>
        )}
        {loading ? (
          <small role="status">Loading conversation…</small>
        ) : !messages.length && !draft ? (
          <>
            <span className="ai-icon">
              <Sparkles />
            </span>
            <h3>Ask about {repo.id}</h3>
            {chat ? (
              ['Explain this file', 'Trace dependencies', 'Suggest a test'].map(
                (s) => (
                  <button
                    key={s}
                    className="prompt"
                    onClick={() =>
                      ask(s, null, s === 'Explain this file' ? path : undefined)
                    }
                  >
                    {s}
                  </button>
                ),
              )
            ) : (
              <button className="button" onClick={newChat}>
                Start conversation
              </button>
            )}
          </>
        ) : null}
        {messages
          .filter((m) => m.id !== draft?.regenerate)
          .map((m) => (
            <ChatMessage key={m.id} message={m} repo={repo} files={files} />
          ))}
        {draft?.question && (
          <ChatMessage
            message={{ role: 'USER', content: draft.question }}
            repo={repo}
            files={files}
          />
        )}
        {draft?.answer && (
          <ChatMessage
            message={{ role: 'ASSISTANT', content: draft.answer }}
            repo={repo}
            files={files}
          />
        )}
        {latest?.role === 'ASSISTANT' && !draft && (
          <button className="chat-action" onClick={() => ask('', latest.id)}>
            <RotateCcw size={13} />
            Regenerate response
          </button>
        )}
        <small role="status">{status}</small>
        <div ref={end} />
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          ask(input)
        }}
      >
        <input
          aria-label="Message the assistant"
          maxLength={4096}
          placeholder="Ask a question…"
          value={input}
          disabled={!!draft}
          onChange={(e) => setInput(e.target.value)}
        />
        {draft ? (
          <button
            type="button"
            className="send"
            key="stop"
            aria-label="Stop generation"
            onClick={(event) => {event.preventDefault();active.current?.abort();setStatus('Generation stopped.')}}
          >
            <Square size={14} />
          </button>
        ) : (
          <button
            className="send"
            disabled={!chat || loading || !input.trim()}
            key="send"
            aria-label="Send message"
          >
            <ArrowUp size={17} />
          </button>
        )}
      </form>
    </section>
  )
}
