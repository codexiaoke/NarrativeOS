import { AutonomousProjectCreationService } from './autonomous-project-creation-service';

export function createAutonomousProjectCreationService(
  options: ConstructorParameters<typeof AutonomousProjectCreationService>[0],
): AutonomousProjectCreationService {
  return new AutonomousProjectCreationService(options);
}

export { AutonomousProjectCreationService } from './autonomous-project-creation-service';
