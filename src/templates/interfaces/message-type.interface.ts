export interface MessageType {
  readonly code: string;
  readonly carriesCapability: boolean;
  readonly requiredVariables: readonly string[];
  readonly subject: string;
  readonly templateFile: string;
  readonly tenantless?: boolean;
  readonly actionPath?: string;
  readonly console?: boolean;
}
