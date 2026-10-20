import { chmodSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { type SessionEvent } from '@deepseek-ai/dsh-session'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { LOADER_SMOKE_TEST_TIMEOUT_MS, runLoaderSmoke } from '@deepseek-ai/dsh-loader-smoke'

/**
 * Keyless REAL-composition coverage: a test-only patch over the shipped
 * headless profile boots the app through the Loader with the iFlow backend
 * pointed at a scripted fake `iflow` CLI, the scripted model delegates once
 * through the subagent tool, and the fake child's stdout answer must reach the
 * parent's tool result verbatim. No model, no key.
 */

const driver = fileURLToPath(new URL('./fixtures/loader/driver.ts', import.meta.url))
const configPath = fileURLToPath(new URL('./fixtures/loader/iflow.patch.yml', import.meta.url))
const fakeIflow = fileURLToPath(new URL('./fixtures/loader/fake-iflow.sh', import.meta.url))
const repoTsconfig = fileURLToPath(new URL('../../../../tsconfig.json', import.meta.url))

async function jsonlFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const paths = await Promise.all(entries.map(async (entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return jsonlFiles(path)
    return entry.isFile() && entry.name.endsWith('.jsonl') ? [path] : []
  }))
  return paths.flat()
}

describe('iFlow subagent delegation through the production profile', () => {
  it('delivers the prompt to the child CLI and returns its stdout as the tool result', async () => {
    chmodSync(fakeIflow, 0o755)
    let events: SessionEvent[] = []
    const { stderr } = await runLoaderSmoke({
      label: 'subagent-iflow composition smoke',
      tempDirPrefix: 'subagent-iflow-e2e-',
      binScript: driver,
      libBinScript: driver,
      configPath,
      tsconfigPath: repoTsconfig,
      env: { DSH_TEST_IFLOW_FAKE: fakeIflow },
      inspect: async (cwd) => {
        const logs = await jsonlFiles(join(cwd, '.sessions'))
        expect(logs).toHaveLength(1)
        const lines = (await readFile(logs[0] as string, 'utf8')).trimEnd().split('\n')
        events = lines.slice(1).map(line => JSON.parse(line) as SessionEvent)
      },
    })
    expect(stderr).not.toContain('UNHANDLED')

    // The mock model delegates once; the fake child's stdout answer arrives
    // in the settlement notice the subagent runtime injects as a user message.
    const toolCalls = events.filter(event => event.type === 'tool/call')
    expect(toolCalls).toHaveLength(1)
    const settlementText = events
      .filter(event => event.type === 'user/message')
      .map(event => event.data.content)
      .flat()
      .filter((block): block is Extract<ContentBlock, { type: 'text' }> => block.type === 'text')
      .map(block => block.text)
      .join('\n')
    expect(settlementText).toContain('Its closing message:')
    expect(settlementText).toContain('fake iflow answer')
  }, LOADER_SMOKE_TEST_TIMEOUT_MS)
})
