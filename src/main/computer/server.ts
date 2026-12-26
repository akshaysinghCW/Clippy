// The agent's computer-use tools (Stage 25), as an in-process MCP server
// (mcp__computer__*). Every call goes through the app's checks and approval
// cards first (session.ts); here it's carried out by the controller.

import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { COMPUTER_SERVER, type ComputerAction } from '@shared/computerUse'
import type { ActionResult, ComputerController } from './controller'

const INSTRUCTIONS =
  'These tools let you see the user’s main display and use the mouse and keyboard in other apps, for tasks no other tool can do. ' +
  'Start with screenshot. Coordinates are pixels in the latest screenshot. After each action you get a new screenshot: check it before the next step. ' +
  'Every action waits for the user to approve it, so plan few, deliberate steps, and say what you are about to do. ' +
  'Some apps are off limits (Clippy itself, System Settings, password managers, terminals and password prompts): calls there are refused, so don’t try to get around that. ' +
  'Prefer file tools, connectors and web tools when they can do the job. Don’t enter passwords or payment details; ask the user to do that.'

function result(r: ActionResult): { content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[]; isError?: boolean } {
  return {
    content: [{ type: 'text', text: r.text }, ...(r.image ? [{ type: 'image' as const, data: r.image, mimeType: 'image/jpeg' }] : [])],
    ...(r.isError ? { isError: true } : {})
  }
}

export function computerServer(controller: ComputerController): McpSdkServerConfigWithInstance {
  const point = { x: z.number().describe('Pixels from the left of the latest screenshot.'), y: z.number().describe('Pixels from the top.') }
  const act = (action: ComputerAction) => async (args: Record<string, unknown>) => result(await controller.act(action, args))
  return createSdkMcpServer({
    name: COMPUTER_SERVER,
    version: '1.0.0',
    instructions: INSTRUCTIONS,
    tools: [
      tool('screenshot', 'Take a screenshot of the main display.', {}, act('screenshot'), { annotations: { readOnlyHint: true } }),
      tool('click', 'Left-click at a point in the latest screenshot.', point, act('click')),
      tool('double_click', 'Double-click at a point.', point, act('double_click')),
      tool('right_click', 'Right-click at a point.', point, act('right_click')),
      tool('move', 'Move the pointer to a point (to show a menu or tooltip).', point, act('move')),
      tool(
        'drag',
        'Drag from one point to another.',
        { ...point, to_x: z.number().describe('Where to drop, from the left.'), to_y: z.number().describe('Where to drop, from the top.') },
        act('drag')
      ),
      tool(
        'scroll',
        'Scroll at a point.',
        { ...point, direction: z.enum(['up', 'down', 'left', 'right']), amount: z.number().optional().describe('Lines, 1–30 (default 5).') },
        act('scroll')
      ),
      tool('type', 'Type text into the app you last clicked into.', { text: z.string().describe('The text; new lines press Return.') }, act('type')),
      tool('key', 'Press a key or shortcut in the app you last clicked into, like "return", "tab", "cmd+s" or "cmd+shift+t".', { keys: z.string() }, act('key')),
      tool('wait', 'Wait a moment (for a page or app to load), then take a screenshot.', { seconds: z.number().optional().describe('0–10 (default 1).') }, act('wait'), {
        annotations: { readOnlyHint: true }
      })
    ]
  })
}
