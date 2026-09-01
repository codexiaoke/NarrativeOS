import { AutonomousProjectCreationService } from './autonomous-project-creation-service';
import { AutonomousProductionFoundationService } from './autonomous-production-foundation-service';

export function createAutonomousProjectCreationService(
  options: ConstructorParameters<typeof AutonomousProjectCreationService>[0],
): AutonomousProjectCreationService {
  return new AutonomousProjectCreationService(options);
}

export function createAutonomousProductionFoundationService(
  options: ConstructorParameters<typeof AutonomousProductionFoundationService>[0],
): AutonomousProductionFoundationService {
  return new AutonomousProductionFoundationService(options);
}

export { AutonomousProjectCreationService } from './autonomous-project-creation-service';
export {
  AutonomousProductionFoundationService,
  automaticDeliverySpecification,
  automaticVisualClassification,
  buildAutomaticVisualBibleDraft,
} from './autonomous-production-foundation-service';
