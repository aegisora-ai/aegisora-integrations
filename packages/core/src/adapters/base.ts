import type {
  AegisoraIntegration,
  IntegrationRequest,
  IntegrationResponse,
} from "../contracts/integration.js";

export interface ProtectableRun {
  run(input: string): Promise<unknown>;
}

export interface ProtectedRun {
  run(input: { input: string }): Promise<{ output: string }>;
}

/**
 * The shape of `Aegisora.protect` from `@aegisora/sdk`.
 */
export type ProtectFunction = (agent: ProtectableRun) => ProtectedRun;

export const GOVERNANCE_BLOCK_OUTPUT =
  "Integration request blocked by Aegisora runtime governance.";

export abstract class BaseIntegration implements AegisoraIntegration {
  abstract readonly provider: AegisoraIntegration["provider"];
  abstract readonly name: string;

  protected abstract executeGoverned(
    request: IntegrationRequest
  ): Promise<IntegrationResponse>;

  async execute(request: IntegrationRequest): Promise<IntegrationResponse> {
    if(request.provider !== this.provider){
      return {
        decision: "BLOCK",
        output: `Provider mismatch: expected ${this.provider}, received ${request.provider}.`,
      };
    }

    if(!request.input.trim()){
      return {
        decision: "BLOCK",
        output: "Integration request blocked: empty input.",
      };
    }

    return this.executeGoverned(request);
  }

  /**
   * Runs `run` behind the Aegisora gate and maps the result to a decision.
   *
   * Fails closed: if the gate refuses or throws before `run` starts, the
   * response is BLOCK and `run` is never called. An error thrown by `run`
   * itself (for example a provider error) is rethrown unchanged.
   */
  protected async executeProtected(
    protect: ProtectFunction,
    input: string,
    run: (input: string) => Promise<unknown>,
    metadata?: Record<string, unknown>
  ): Promise<IntegrationResponse> {
    let started = false;
    let output: unknown;

    try {
      const execution = await protect({
        async run(value: string) {
          started = true;
          return run(value);
        },
      }).run({ input });

      output = execution.output;
    } catch (error) {
      if(started){
        throw error;
      }

      return {
        decision: "BLOCK",
        output: GOVERNANCE_BLOCK_OUTPUT,
        metadata,
      };
    }

    return {
      decision: "ALLOW",
      output: typeof output === "string" ? output : "",
      metadata,
    };
  }
}
