import type {
  ResearchRuntimeSearchRequest,
  ResearchRuntimeSearchResponse,
} from '@narrativeos/contracts/internal';

export interface ResearchRuntimePort {
  search(request: ResearchRuntimeSearchRequest): Promise<ResearchRuntimeSearchResponse>;
}
