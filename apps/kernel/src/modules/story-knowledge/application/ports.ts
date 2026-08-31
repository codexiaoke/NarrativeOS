export interface StoryKnowledgeProjectScope {
  readonly projectId: string;
  readonly projectRoot: string;
}

export interface StoryKnowledgeProjectScopeResolver {
  resolveProjectScope(projectId: string): Promise<StoryKnowledgeProjectScope>;
}

export interface StoryKnowledgeClock {
  now(): string;
}

export interface StoryKnowledgeIdGenerator {
  generate(): string;
}
