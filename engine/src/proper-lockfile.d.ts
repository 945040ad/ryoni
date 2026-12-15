// The one call computer.ts makes; pi locks its auth.json the same way.
declare module "proper-lockfile" {
  const lockfile: { lock(file: string, options?: { retries?: { retries?: number; minTimeout?: number; maxTimeout?: number } }): Promise<() => Promise<void>> };
  export default lockfile;
}
