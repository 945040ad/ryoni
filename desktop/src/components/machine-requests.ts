import type { RyoportRequest } from "../ryoku-native-api";

export function errorText(error: unknown) {
  return error instanceof Error ? error.message.split(": Error: ").at(-1) ?? error.message : "Ryoport did not complete the action.";
}

export async function request(action: RyoportRequest) {
  if (!window.ryoni) throw new Error("Open Ryoni on your desktop.");
  return window.ryoni.engine(action);
}
