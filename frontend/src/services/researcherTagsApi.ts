import { RESEARCH_TAGS, type ResearchTag } from '../engines/researchAnalysis.ts'
import { appRequest, AppApiError } from './appApi.ts'

export type SavedResearcherTag = { researcherId: string; researcherName: string; tags: ResearchTag[]; revision: number; updatedAt: string }

function valid(value: unknown): SavedResearcherTag | null {
  if (!value || typeof value !== 'object') return null
  const item = value as Record<string, unknown>; const tags = item.tags
  if (typeof item.researcherId !== 'string' || !/^[\p{L}\p{N}._/-]{1,100}$/u.test(item.researcherId)
      || typeof item.researcherName !== 'string' || !item.researcherName.trim() || item.researcherName.length > 200
      || !Array.isArray(tags) || tags.some((tag) => !RESEARCH_TAGS.includes(tag as ResearchTag))
      || typeof item.revision !== 'number' || !Number.isInteger(item.revision) || item.revision < 1
      || typeof item.updatedAt !== 'string') return null
  return item as SavedResearcherTag
}

export async function loadResearcherTags(teamId: string) {
  const response = await appRequest(`/app/researcher-tags?teamId=${encodeURIComponent(teamId)}`) as Record<string, unknown>
  if (!response || !Array.isArray(response.mappings)) throw new AppApiError(503)
  const mappings = response.mappings.map(valid); if (mappings.some((item) => !item)) throw new AppApiError(503)
  return mappings as SavedResearcherTag[]
}

export async function saveResearcherTags(teamId: string, researcherId: string, researcherName: string, tags: ResearchTag[], expectedRevision: number) {
  const response = await appRequest('/app/researcher-tags', { teamId, researcherId, researcherName, tags, expectedRevision }, 'PUT')
  const mapping = valid(response); if (!mapping) throw new AppApiError(503)
  return mapping
}
