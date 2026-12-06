/** One message type in the catalogue. */
export interface MessageType {
  readonly code: string;
  readonly carriesCapability: boolean;
  readonly requiredVariables: readonly string[];
  readonly subject: string;
  readonly templateFile: string;
  /**
   * Pre-tenant class (010 R-610): sent before any gym exists, so the message
   * carries `tenantId: null`. The ONLY types for which that is accepted; every
   * other type with a null tenant is quarantined. No settle notice is
   * published for them (Audit stores tenant activity only) - metrics count them.
   */
  readonly tenantless?: boolean;
  /** Path (after the app base URL) of the link built from the capability; `{slug}` and `{token}` are filled in. */
  readonly actionPath?: string;
}
