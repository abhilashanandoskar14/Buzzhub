import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { mock, test } from 'node:test'

const calls=[]
mock.module('../src/services/appApi.ts',{exports:{appRequest:async(...args)=>{calls.push(args);return args[0].includes('users')?{users:[],nextCursor:null}:{operationId:'synthetic-operation',expiresAt:1}}}})
const api=await import('../src/services/mfaAdminApi.ts')

test('administrator directory pagination and controlled reset use only protected routes',async()=>{
  calls.length=0
  await api.listMfaUsers('synthetic@example.invalid','opaque-cursor')
  await api.createMfaOperation('00000000-0000-4000-8000-000000000002','DEVICE_REPLACEMENT')
  assert.match(calls[0][0],/^\/app\/admin\/mfa\/users\?/)
  assert.match(calls[0][0],/cursor=opaque-cursor/)
  assert.deepEqual(calls[1],['/app/admin/mfa/resets',{targetUserId:'00000000-0000-4000-8000-000000000002',reason:'DEVICE_REPLACEMENT'},'POST'])
})

test('own replacement is separate from another-user reset',async()=>{
  calls.length=0
  await api.createMfaOperation('00000000-0000-4000-8000-000000000001','DEVICE_REPLACEMENT',true)
  await api.associateSelf('00000000-0000-4000-8000-000000000003','synthetic-approval-not-a-secret')
  await api.verifySelf('00000000-0000-4000-8000-000000000003','123456')
  assert.equal(calls[0][0],'/app/mfa/self-change')
  assert.match(calls[1][0],/self-associate$/)
  assert.match(calls[2][0],/self-verify$/)
})

test('MFA views contain no credential persistence or logging path',async()=>{
  const sources=await Promise.all(['../src/pages/UserAdministrationPage.tsx','../src/pages/SettingsPage.tsx','../src/services/mfaAdminApi.ts'].map(path=>readFile(new URL(path,import.meta.url),'utf8')))
  const text=sources.join('\n')
  for(const forbidden of ['sessionStorage.setItem','indexedDB','console.log','console.error',"localStorage.setItem('password", "localStorage.setItem('code", "localStorage.setItem('setup"])assert.equal(text.includes(forbidden),false)
  assert.match(text,/localStorage\.setItem\('buzzhub-theme'/)
  assert.match(text,/generation\.current/)
  assert.match(text,/setPassword\(''\)/)
  assert.match(text,/setCode\(''\)/)
  assert.match(text,/cannot safely cancel after replacement verification was submitted/)
  assert.match(text,/Google is not a fallback afterward/)
  assert.match(text,/RECONCILIATION_REQUIRED|could not confirm the final authenticator state/)
  assert.equal(text.includes('/cancel'),false)
})
