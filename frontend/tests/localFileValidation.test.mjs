import './tsx-loader.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'

const {
  formatFileSize,
  maximumLocalFileBytes,
  validateLocalFile,
} = await import('../src/services/localFileValidation.ts')

test('accepts supported file metadata without retaining file contents', () => {
  const file = { name: 'synthetic research.XLSX', size: 2048, type: 'application/octet-stream', content: 'must not be retained' }
  const result = validateLocalFile(file, 'Primary')
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.metadata, {
    id: 'Primary-synthetic research.XLSX-2048',
    name: 'synthetic research.XLSX',
    size: 2048,
    extension: 'xlsx',
    mediaType: 'application/octet-stream',
    purpose: 'Primary',
  })
  assert.equal('content' in result.metadata, false)
})

test('rejects unsupported, empty and oversized files', () => {
  assert.match(validateLocalFile({ name: 'payload.exe', size: 0, type: '' }, 'QA').errors.join(' '), /Excel, CSV, PDF or Word/)
  assert.match(validateLocalFile({ name: 'large.pdf', size: maximumLocalFileBytes + 1, type: 'application/pdf' }, 'QA').errors.join(' '), /10 MB/)
})

test('formats file sizes for review without reading a file', () => {
  assert.equal(formatFileSize(17), '17 B')
  assert.equal(formatFileSize(1536), '1.5 KB')
  assert.equal(formatFileSize(2 * 1024 * 1024), '2.0 MB')
})
