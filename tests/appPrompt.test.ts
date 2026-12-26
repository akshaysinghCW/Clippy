import { describe, expect, it } from 'vitest'
import { appPrompt } from '../src/main/agent/appPrompt'

describe('appPrompt', () => {
  it('names the working folder and includes the memory, marked as from the start of the chat', () => {
    const p = appPrompt('/work', '# Memory\n<memory>\n- metric\n</memory>')
    expect(p).toContain('one working folder: /work.')
    expect(p).toContain('<memory>\n- metric\n</memory>\nThis copy of the memory is from when this chat started.')
  })

  it('adds a linked project\'s instructions, and nothing for a project without any', () => {
    const p = appPrompt('/work', '', { name: 'Website', instructions: 'Use British English.' })
    expect(p).toContain('linked to your team\'s project "Website"')
    expect(p).toContain('<project-instructions>\nUse British English.\n</project-instructions>')
    expect(appPrompt('/work', '', { name: 'Empty', instructions: '  ' })).not.toContain('Project instructions')
  })

  it('adds the team\'s instructions before the project\'s', () => {
    const p = appPrompt('/work', '', { name: 'Website', instructions: 'Use Astro.' }, { name: 'Team Rocket', instructions: 'British English.' })
    expect(p).toContain('<team-instructions>\nBritish English.\n</team-instructions>')
    expect(p.indexOf('Team instructions')).toBeLessThan(p.indexOf('Project instructions'))
  })

  it('says nothing that could go stale during a chat', () => {
    // The CLI keeps a chat's first system prompt, so settings that can change mid-chat must not appear as facts.
    const p = appPrompt('/work', '')
    expect(p).not.toMatch(/safe mode is on/i)
    expect(p).not.toMatch(/no network access/i)
    expect(p).not.toMatch(/there is no shell/i)
    expect(p).not.toContain('memory is from')
  })
})
