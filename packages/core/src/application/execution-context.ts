export interface ExecutionContext {
  readonly clientId: string;
  readonly permissions: readonly ('read' | 'write' | 'admin')[];
  /** null grants this local owner's client access to all projects. */
  readonly allowedProjectRefs: readonly string[] | null;
}
