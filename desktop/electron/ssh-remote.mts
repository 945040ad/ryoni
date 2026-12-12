export const sshNodeRelease = "v22.24.0";
const marker = "RYONI_SSH ";

export const quote = (text: string) => "'" + text.replaceAll("'", "'\\''") + "'";
export const node = (script: string, ...args: string[]) => ["node", "-e", quote(script), ...args.map(quote)].join(" ");
export const login = (script: string) => "sh -lc " + quote(`export PATH="\${XDG_DATA_HOME:-$HOME/.local/share}/ryoni-ssh/node-${sshNodeRelease}/bin:$HOME/.local/bin:$HOME/bin:$PATH"; umask 077; ` + script);
export const report = 'console.log("RYONI_SSH " + JSON.stringify(';

export function remoteValue<T>(stdout: string): T {
  const last = stdout.split(/\r?\n/).reverse().find(line => line.startsWith(marker));
  if (!last) throw new Error("The remote login did not return a Ryoni response.");
  return JSON.parse(last.slice(marker.length)) as T;
}
