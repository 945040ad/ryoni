/** Notes every harness reads at the start of a chat. Without a cwd they apply everywhere. */
export interface SharedNotes { cwd?: string; text: string }
export type SharedMemoryRequest = { op: "shared-memory" } | { op: "shared-memory-save"; cwd?: string; text: string };
export interface SharedMemoryReply { sharedMemory?: SharedNotes[] }
export const sharedMemoryLimit = 12_000;
