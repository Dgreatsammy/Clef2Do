// Provider-independent analysis entry point. Real providers are NOT implemented here: callers inject an `Analyser`.
// Order: exact cache first (nothing leaves the device), then, only with matching per-request consent, the analyser.
import type { NotationContext, Suggestion } from './types.ts'
import { type CacheKeyInputs, type ExactCache } from './exactCache.ts'

export interface AnalyserIdentity {
  provider: string
  model: string
  modelVersion: string | null
  promptVersion: string
}

export interface AnalysisRequest {
  /** Unique per request. Consent is bound to it, so it cannot be reused for another request. */
  requestId: string
  scoreId: string
  imageFingerprint: string
  /** The crop bytes, handed to the analyser only. Never stored by this module. */
  image: Uint8Array
  context: NotationContext
  question: string
  settings: Record<string, unknown>
}

export interface Analyser {
  identity: AnalyserIdentity
  /** True when `analyse` sends the image or context off this device. Such analysers need consent every time. */
  sendsDataOffDevice: boolean
  /** API keys, if any, belong inside the analyser instance, supplied at run time. This module never sees them. */
  analyse(request: AnalysisRequest): Promise<Suggestion[]>
}

/** Explicit consent for one request to one provider for one image. Single use: not stored, not carried over. */
export interface RequestConsent {
  requestId: string
  provider: string
  imageFingerprint: string
}

export type AnalysisOutcome =
  | { status: 'cache-hit'; suggestions: Suggestion[]; verified: false }
  | { status: 'analysed'; suggestions: Suggestion[]; verified: false }
  | { status: 'consent-required' }
  | { status: 'no-analyser' }
  | { status: 'error'; message: string }

export function cacheInputsFor(request: AnalysisRequest, identity: AnalyserIdentity): CacheKeyInputs {
  return {
    imageFingerprint: request.imageFingerprint,
    context: request.context,
    provider: identity.provider,
    model: identity.model,
    modelVersion: identity.modelVersion,
    promptVersion: identity.promptVersion,
    settings: { ...request.settings, question: request.question },
  }
}

export async function analyseWithMemory(args: {
  request: AnalysisRequest
  analyser: Analyser | null
  cache: ExactCache | null
  consent?: RequestConsent
  now?: number
}): Promise<AnalysisOutcome> {
  const { request, analyser, cache, consent, now } = args
  if (analyser === null) return { status: 'no-analyser' }
  const inputs = cacheInputsFor(request, analyser.identity)
  if (cache !== null) {
    try {
      const hit = await cache.get(inputs, now)
      if (hit !== null) return { status: 'cache-hit', suggestions: hit.suggestions, verified: false }
    } catch {
      // The cache is best-effort; continue as a miss.
    }
  }
  if (analyser.sendsDataOffDevice) {
    const ok =
      consent !== undefined &&
      consent.requestId === request.requestId &&
      consent.provider === analyser.identity.provider &&
      consent.imageFingerprint === request.imageFingerprint
    if (!ok) return { status: 'consent-required' }
  }
  let suggestions: Suggestion[]
  try {
    suggestions = await analyser.analyse(request)
  } catch (e) {
    return { status: 'error', message: e instanceof Error ? e.message : 'analysis failed' }
  }
  if (cache !== null) {
    try {
      await cache.put(inputs, suggestions, now)
    } catch {
      // A failed cache write never loses the result.
    }
  }
  return { status: 'analysed', suggestions, verified: false }
}

