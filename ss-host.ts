// The part of `ctx.host` this plugin uses (docs/sdk/plugin-sdk.d.ts in arra-oracle-v3). Declared here so the plugin
// imports nothing from core; plugin.json asks for exactly these members in `host.needs`.

export interface SessionsHost {
  db: {
    all<T = Record<string, unknown>>(sql: string, params?: unknown[]): T[];
  };
  tenant: {
    id(): string;
    where(alias?: string): { clause: string; params: string[] };
  };
  documents: {
    get(id: string): Promise<unknown>;
    learn(input: { pattern: string; source?: string; concepts?: string[]; project?: string; id?: string; sourceFile?: string; createdBy?: string }): Promise<unknown>;
  };
}
