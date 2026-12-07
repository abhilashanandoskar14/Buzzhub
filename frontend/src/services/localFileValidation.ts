import type { LocalFileMetadata } from '../models/demo'

export const maximumLocalFileBytes = 10 * 1024 * 1024
export const supportedLocalExtensions = ['xlsx', 'xls', 'csv', 'pdf', 'doc', 'docx'] as const

type FileLike = Pick<File, 'name' | 'size' | 'type'>

export type LocalFileValidation = {
  metadata: LocalFileMetadata | null
  errors: string[]
}

export function validateLocalFile(
  file: FileLike,
  purpose: LocalFileMetadata['purpose'],
): LocalFileValidation {
  const name = file.name.trim()
  const extension = name.includes('.') ? name.split('.').pop()?.toLowerCase() ?? '' : ''
  const errors: string[] = []
  if (!name || name.length > 180) errors.push('Use a file name between 1 and 180 characters.')
  if (!supportedLocalExtensions.includes(extension as (typeof supportedLocalExtensions)[number])) {
    errors.push('Choose an Excel, CSV, PDF or Word file.')
  }
  if (file.size <= 0) errors.push('The selected file is empty.')
  if (file.size > maximumLocalFileBytes) errors.push('Files must be 10 MB or smaller.')
  return {
    errors,
    metadata: errors.length ? null : {
      id: `${purpose}-${name}-${file.size}`,
      name,
      size: file.size,
      extension,
      mediaType: file.type || 'application/octet-stream',
      purpose,
    },
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
