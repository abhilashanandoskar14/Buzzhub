import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

let auth
mock.module('../src/auth/AuthContext.tsx', { exports: { useAuth: () => auth } })
mock.module('react-router', { exports: {
  useLocation: () => ({ pathname: '/projects', search: '' }),
  Navigate: ({ to }) => createElement('span', null, `redirect:${to}`),
  Outlet: () => createElement('span', null, 'protected-content'),
} })
const guards = await import('../src/auth/RouteGuards.tsx')

test('every guard blocks stale cached role when server validation fails', () => {
  auth = { status: 'error', isAdministrator: true, sessionError: 'Access service unavailable.' }
  for (const guard of [guards.RequireAuthentication, guards.RequireAdministrator, guards.RedirectAuthenticatedUser]) {
    const markup = renderToStaticMarkup(createElement(guard))
    assert.ok(markup.includes('Access service unavailable.'))
    assert.ok(markup.includes('Retry access check'))
    assert.ok(!markup.includes('protected-content'))
  }
})

test('server-authorized roles preserve administrator route guards', () => {
  auth = { status: 'authenticated', isAdministrator: false }
  assert.ok(renderToStaticMarkup(createElement(guards.RequireAdministrator)).includes('redirect:/'))
  auth.isAdministrator = true
  assert.ok(renderToStaticMarkup(createElement(guards.RequireAdministrator)).includes('protected-content'))
})

test('checking and unauthenticated sessions cannot render protected content', () => {
  for (const status of ['checking', 'unauthenticated']) {
    auth = { status, isAdministrator: false }
    assert.ok(!renderToStaticMarkup(createElement(guards.RequireAuthentication)).includes('protected-content'))
  }
})
