import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
const { default: AuthenticatorSetupCode } = await import('../src/components/AuthenticatorSetupCode.tsx')

test('setup renders an actual local SVG QR and its matching manual key', () => {
  const key = Array.from(randomBytes(32), value => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[value % 32]).join('')
  const setup = { sharedSecret: key, setupUri: `otpauth://totp/BuzzHub:synthetic?secret=${key}&issuer=BuzzHub` }
  const markup = renderToStaticMarkup(createElement(AuthenticatorSetupCode, { setup }))
  assert.ok(markup.includes('<svg'))
  assert.ok(markup.includes('<path'))
  assert.ok(markup.includes('Manual authenticator setup key'))
  assert.ok(markup.includes(`>${key}</code>`))
  assert.ok(!markup.includes('<img'))
  assert.ok(!markup.includes('otpauth:'))
  assert.ok(!markup.includes('PREVIEW'))
  const changed = renderToStaticMarkup(createElement(AuthenticatorSetupCode, {
    setup: { ...setup, setupUri: setup.setupUri + '&period=60' },
  }))
  const path = value => value.match(/<path[^>]*d="([^"]+)"/g)?.join('')
  assert.ok(path(markup) !== path(changed), 'QR modules must encode the supplied setup URI')
})
