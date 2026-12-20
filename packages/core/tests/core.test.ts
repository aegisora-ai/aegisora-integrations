import type {
  IntegrationRequest,
  IntegrationResponse,
} from "../src/contracts/integration.js";
import { BaseIntegration, type ProtectFunction } from "../src/adapters/base.js";
import { IntegrationRegistry } from "../src/adapters/registry.js";
import { ReferenceIntegration } from "../src/adapters/reference.js";

const reference = new ReferenceIntegration();
const registry = new IntegrationRegistry();

registry.register(reference);

if(!registry.has("custom")){
  throw new Error("Registry registration failed.");
}

if(registry.get("custom") !== reference){
  throw new Error("Registry lookup failed.");
}

const mismatch = await reference.execute({
  provider: "openai",
  operation: "execute",
  input: "test",
});

if(mismatch.decision !== "BLOCK"){
  throw new Error("Provider boundary failed.");
}

const allowed = await reference.execute({
  provider: "custom",
  operation: "execute",
  input: "foundation-test",
});

if(allowed.decision !== "ALLOW"){
  throw new Error("ALLOW failed.");
}

const blocked = await reference.execute({
  provider: "custom",
  operation: "execute",
  input: "",
});

if(blocked.decision !== "BLOCK"){
  throw new Error("BLOCK failed.");
}

const escalated = await reference.execute({
  provider: "custom",
  operation: "production-deploy",
  input: "release",
});

if(escalated.decision !== "ESCALATE"){
  throw new Error("ESCALATE failed.");
}

class ProtectedProbe extends BaseIntegration {
  readonly provider = "custom" as const;
  readonly name = "protected-probe";
  runCount = 0;

  constructor(
    private readonly protect: ProtectFunction,
    private readonly fail = false
  ) {
    super();
  }

  protected async executeGoverned(
    request: IntegrationRequest
  ): Promise<IntegrationResponse> {
    return this.executeProtected(
      this.protect,
      request.input,
      async (input: string) => {
        this.runCount += 1;

        if(this.fail){
          throw new Error("provider failed");
        }

        return input === "undefined" ? undefined : "ran: " + input;
      }
    );
  }
}

const passThrough: ProtectFunction = (agent) => ({
  async run({ input }) {
    return { output: (await agent.run(input)) as string };
  },
});

const refusing: ProtectFunction = () => ({
  async run() {
    throw new Error("BLOCKED");
  },
});

const allowedProbe = new ProtectedProbe(passThrough);
const allowedRun = await allowedProbe.execute({
  provider: "custom",
  operation: "execute",
  input: "safe",
});

if(allowedRun.decision !== "ALLOW" || allowedRun.output !== "ran: safe"){
  throw new Error("executeProtected ALLOW failed.");
}

const undefinedRun = await allowedProbe.execute({
  provider: "custom",
  operation: "execute",
  input: "undefined",
});

if(typeof undefinedRun.output !== "string"){
  throw new Error("executeProtected returned a non-string output.");
}

const refusedProbe = new ProtectedProbe(refusing);
const refusedRun = await refusedProbe.execute({
  provider: "custom",
  operation: "execute",
  input: "anything",
});

if(refusedRun.decision !== "BLOCK" || refusedProbe.runCount !== 0){
  throw new Error("executeProtected did not fail closed on a gate refusal.");
}

const failingProbe = new ProtectedProbe(passThrough, true);
let providerError: unknown;

try {
  await failingProbe.execute({
    provider: "custom",
    operation: "execute",
    input: "safe",
  });
} catch (error) {
  providerError = error;
}

if(!(providerError instanceof Error) || providerError.message !== "provider failed"){
  throw new Error("executeProtected hid a provider error.");
}

console.log("CORE_REGISTRY=PASS");
console.log("CORE_BOUNDARY=PASS");
console.log("ALLOW=PASS");
console.log("BLOCK=PASS");
console.log("ESCALATE=PASS");
console.log("FAIL_CLOSED=PASS");
console.log("CORE_RESULT=PASS");
