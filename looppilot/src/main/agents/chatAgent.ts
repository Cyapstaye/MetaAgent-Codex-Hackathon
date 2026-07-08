import { streamText } from './openai'
import { CHAT_AGENT_SYSTEM } from './prompts'
import type { ChatMessage } from '../../shared/types'

export interface AssistantReplyEvent {
  userText: string
  assistantText: string
  history: ChatMessage[]
}

/**
 * Chat Agent — holds the Builder conversation history (single conversation
 * at a time; reset when a new loop is started).
 */
export class ChatAgent {
  private history: ChatMessage[] = []
  private busy = false
  private assistantReplyListeners = new Set<(event: AssistantReplyEvent) => void>()

  reset(): void {
    this.history = []
  }

  getHistory(): ChatMessage[] {
    return [...this.history]
  }

  onAssistantReply(listener: (event: AssistantReplyEvent) => void): () => void {
    this.assistantReplyListeners.add(listener)
    return () => this.assistantReplyListeners.delete(listener)
  }

  /** Streams one assistant turn; history is updated only on success. */
  async sendUserMessage(text: string, onDelta: (delta: string) => void): Promise<string> {
    if (this.busy) throw new Error('A previous message is still processing. Try again shortly.')
    this.busy = true
    try {
      const fullText = await streamText({
        operation: 'chat.stream',
        system: CHAT_AGENT_SYSTEM,
        messages: [...this.history, { role: 'user', content: text }],
        onDelta
      })
      this.history.push({ role: 'user', content: text })
      this.history.push({ role: 'assistant', content: fullText })
      this.emitAssistantReply({
        userText: text,
        assistantText: fullText,
        history: this.getHistory()
      })
      return fullText
    } finally {
      this.busy = false
    }
  }

  private emitAssistantReply(event: AssistantReplyEvent): void {
    for (const listener of this.assistantReplyListeners) {
      listener(event)
    }
  }
}
