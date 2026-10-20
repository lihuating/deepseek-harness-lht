import type { Context } from '@deepseek-ai/cordis'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import { ToolCallId, LlmAdapter } from '@deepseek-ai/dsh-llm'

/**
 * Test adapter for the `mock-delegate` model: the first request calls the
 * `subagent` tool once, and the follow-up streams the settlement notice's
 * closing text back verbatim — so the fake iFlow child's answer reaches the
 * REPL stdout for the driving e2e to assert.
 */
class MockDelegatingAdapter extends LlmAdapter {
  async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const textBlocks = (blocks: readonly { type: string; text?: string }[]): string =>
      blocks.filter(block => block.type === 'text')
        .map(block => block.text ?? '')
        .join('')

    const last = options.messages.at(-1)
    // The subagent tool runs children in the background: the answer is not a
    // tool result but the settlement notice's closing message, delivered as a
    // user-role message owned by `subagent-settled`.
    const settlementText = last?.role === 'user' && last.source?.kind === 'subagent-settled'
      ? textBlocks(last.content)
      : ''

    if (settlementText.length > 0) {
      const closingMarker = 'Its closing message:'
      const markerIndex = settlementText.indexOf(closingMarker)
      const closing = markerIndex === -1 ? settlementText : settlementText.slice(markerIndex + closingMarker.length).trim()
      const reply = `child reported:\n${closing}`
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: reply }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: reply } }
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: reply.length } }
      yield { type: 'finish', reason: { kind: 'stop' } }
      return
    }

    // A delegation is already in flight; wait for its settlement notice.
    const alreadyDelegated = options.messages.some(message =>
      message.role === 'assistant' && message.content?.some(block => block.type === 'tool-call'))
    if (alreadyDelegated) {
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: '' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: '' } }
      yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
      return
    }

    const args = JSON.stringify({ description: 'iflow probe', prompt: 'report your answer' })
    yield { type: 'block-start', index: 0, blockType: 'tool-call' }
    yield { type: 'tool-call-delta', index: 0, id: ToolCallId('call-delegate'), name: 'subagent', argumentsDelta: args }
    yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: ToolCallId('call-delegate'), name: 'subagent', arguments: args } }
    yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } }
    yield { type: 'finish', reason: { kind: 'tool-calls' } }
  }
}

export const name = 'mock-llm'
export const inject = ['llm']

/**
 * Register the delegating mock adapter under the `mock` provider.
 * @param ctx - the plugin context supplying `ctx.llm`.
 */
export function apply(ctx: Context): void {
  ctx.llm.registerAdapter(['mock'], new MockDelegatingAdapter())
}
