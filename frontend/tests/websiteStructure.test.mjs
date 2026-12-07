import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const { navigationItems } = await import('../src/routeConfig.ts')

test('first-release navigation exposes every approved page exactly once', () => {
  assert.deepEqual(navigationItems.map(item => item.to), [
    '/',
    '/new-analysis',
    '/projects',
    '/analytics',
    '/ai-output-converter',
    '/confidence-review',
    '/master-data',
    '/user-administration',
    '/settings',
    '/help',
  ])
  assert.equal(new Set(navigationItems.map(item => item.to)).size, navigationItems.length)
})

test('only user administration is hidden from non-administrator navigation', () => {
  const restricted = navigationItems.filter(item => item.administratorOnly)
  assert.deepEqual(restricted.map(item => item.to), ['/user-administration'])
})
