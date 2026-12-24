import type { InspectionResult, InspectionSelection } from '@narrativeos/contracts/production/inspection';
export interface MediaInspector {
  inspect(sourceSha256: string, selection: InspectionSelection): Promise<InspectionResult>;
  lookup(inspectionRef: string): Promise<InspectionResult>;
  file(inspectionRef: string, artifactSha256: string): Promise<{ mimeType: string; bytes: Buffer }>;
}
