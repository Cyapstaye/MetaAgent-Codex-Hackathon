import { useEffect, useRef, useState } from 'react'
import type { ChatMessage } from '../../../shared/types'

interface ChatPanelProps {
  messages: ChatMessage[]
  /** non-null while the assistant turn is streaming */
  streamingText: string | null
  onSend: (text: string) => void
  disabled?: boolean
  placeholder?: string
}

export default function ChatPanel({
  messages,
  streamingText,
  onSend,
  disabled,
  placeholder
}: ChatPanelProps): React.JSX.Element {
  const [input, setInput] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, streamingText])

  const send = (): void => {
    const text = input.trim()
    if (!text || disabled) return
    setInput('')
    onSend(text)
  }

  return (
    <div className="chat-panel">
      <div className="chat-messages" ref={scrollRef}>
        {messages.length === 0 && streamingText === null && (
          <div className="chat-turn assistant">
            <div className="chat-msg assistant">
              What loop would you like to run? For example: &quot;Use Claude Code in iTerm and keep
              fixing the project until every test passes.&quot;
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`chat-turn ${m.role}`}>
            <div className={`chat-msg ${m.role}`}>{m.content}</div>
          </div>
        ))}
        {streamingText !== null && (
          <div className="chat-turn assistant">
            <div className="chat-msg assistant streaming">{streamingText}</div>
          </div>
        )}
      </div>
      <div className="chat-input-row">
        <textarea
          rows={1}
          value={input}
          placeholder={placeholder ?? 'Message LoopPilot'}
          disabled={disabled}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
        />
        <div className="chat-composer-bar">
          <div className="composer-spacer" />
          <button
            className="primary composer-send"
            onClick={send}
            disabled={disabled || !input.trim()}
            aria-label="Send message"
          >
            ↑
          </button>
        </div>
      </div>
    </div>
  )
}
