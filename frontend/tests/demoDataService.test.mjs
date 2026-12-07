import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { demoDataService, loadDemoWorkspace } = await import('../src/services/demoDataService.ts')

test('returns deterministic isolated demonstration fixtures', async () => {
  const first = await demoDataService.load()
  const second = loadDemoWorkspace()
  assert.deepEqual(first, second)
  first.projects[0].name = 'Locally changed'
  assert.notEqual(first.projects[0].name, loadDemoWorkspace().projects[0].name)
})

test('fixtures remain synthetic and preserve the confirmed team lifecycle', () => {
  const data = loadDemoWorkspace()
  assert.ok(data.users.every(user => user.id.startsWith('demo-') && user.emailLabel.endsWith('example.invalid')))
  assert.deepEqual(data.teamSummaries.map(item => item.team), ['Finserv', 'SMB', 'Education', 'Home', 'Health'])
  const legal = data.masterRecords.find(item => item.label === 'Legal')
  assert.equal(legal?.status, 'Inactive')
})
