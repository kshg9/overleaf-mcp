// Helpers for reaching a user's Durable Object from the Worker.

import type { UserSession, ToolCallOutcome } from "./user-session";

export type { ToolCallOutcome } from "./user-session";

function userStub(env: Env, userId: string): DurableObjectStub<UserSession> {
  const id = env.USER_SESSION.idFromName(userId);
  return env.USER_SESSION.get(id) as DurableObjectStub<UserSession>;
}

export async function callUserTool(
  env: Env,
  userId: string,
  name: string,
  args: unknown,
): Promise<ToolCallOutcome> {
  return await userStub(env, userId).callTool(userId, name, args);
}

/** Clear the DO's cached identity, socket, and project state after reconnect/disconnect. */
export async function notifyCredentialChanged(env: Env, userId: string): Promise<void> {
  try {
    await userStub(env, userId).credentialChanged(userId);
  } catch (error) {
    console.warn(
      "Could not notify UserSession of credential change",
      error instanceof Error ? error.message : String(error),
    );
  }
}
