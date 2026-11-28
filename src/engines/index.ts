import type { EngineId } from '../config'
import { docusaurus } from './docusaurus'
import { starlight } from './starlight'
import type { Engine } from './types'

const ALL: Record<EngineId, Engine> = { docusaurus, starlight }

export const engineFor = (id: EngineId): Engine => ALL[id]
export type { Engine }
