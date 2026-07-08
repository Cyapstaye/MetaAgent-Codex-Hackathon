import ChatPanel from '../components/ChatPanel'
import SpecPane from '../components/SpecPane'
import type { LoopSpec } from '../../../shared/schemas'
import type { ChatMessage } from '../../../shared/types'

interface BuilderProps {
  spec: LoopSpec
  messages: ChatMessage[]
  streamingText: string | null
  chatDisabled?: boolean
  onSend: (text: string) => void
  onConfirm: () => void
}

export default function Builder({
  spec,
  messages,
  streamingText,
  chatDisabled,
  onSend,
  onConfirm
}: BuilderProps): React.JSX.Element {
  return (
    <div className="builder">
      <ChatPanel
        messages={messages}
        streamingText={streamingText}
        onSend={onSend}
        disabled={chatDisabled}
      />
      <SpecPane spec={spec} onConfirm={onConfirm} />
    </div>
  )
}
