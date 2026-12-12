import { login, node, remoteValue, report } from "./ssh-remote.mjs";
import { SshFileTransfer } from "./ssh-file-transfer.mjs";
import type { SshEnvironments } from "./ssh-environments.mjs";
import type { VoiceOptions } from "./voice.mjs";
import { downloadWhisper, whisperTiny, whisperTinyPath } from "./whisper-voice.mjs";

type RemoteResult = { ready: boolean; canInstall?: boolean; detail?: string };
const source = `
const fs=require("node:fs"), p=require("node:path"), os=require("node:os");
const {spawnSync,execFile}=require("node:child_process");
const {promisify}=require("node:util");
const home=os.homedir();
const state=process.env.XDG_STATE_HOME||p.join(home,".local","state");
const data=process.env.XDG_DATA_HOME||p.join(home,".local","share");
const models=p.join(data,"ryoni","voice-models");
const tiny=p.join(models,"ggml-tiny.bin");
const runnable=n=>spawnSync("sh",["-c",'command -v "$1"',"_",n],{stdio:"ignore"}).status===0;
function ggml(file) {
  try {
    const fd = fs.openSync(file, fs.constants.O_RDONLY|fs.constants.O_NONBLOCK);
    try {
      const sample=Buffer.alloc(4);
      return fs.fstatSync(fd).isFile()&&fs.readSync(fd,sample,0,sample.length,0)===4&&sample.readUInt32LE()===0x67676d6c;
    } finally { fs.closeSync(fd); }
  } catch { return false; }
}
function regular(path) { try { return fs.statSync(path).isFile(); } catch { return false; } }
function select(path) {
  const ffmpeg = runnable("ffmpeg"), whisper = runnable("whisper-cli"), ryoku = runnable("ryoku-dictate");
  const canInstall = ffmpeg && whisper && !ggml(tiny);
  if (!ffmpeg || !whisper&&!ryoku) return {ready:false,detail:"The host needs FFmpeg and whisper.cpp or Ryoku Dictation."};
  if (path) {
    if (whisper && ggml(path)) return {ready:true,model:path,engine:"whisper",canInstall};
    if (ryoku && /\\.onnx$/i.test(path) && regular(path)) return {ready:true,model:path,engine:"ryoku",canInstall};
    return {ready:false,canInstall,detail:"That speech model is unavailable on the SSH host."};
  }
  if (whisper && ggml(tiny)) return {ready:true,model:tiny,engine:"whisper"};
  if (ryoku) {
    const config=spawnSync("ryoku-dictate",["--print-config"],{encoding:"utf8",timeout:2500});
    const native=config.stdout?.match(/^model=(.+)$/m)?.[1]?.trim();
    if (native && regular(native)) return {ready:true,model:native,engine:"ryoku",canInstall};
  }
  return {ready:false,canInstall,detail:"Download a speech model or enter its path on the SSH host."};
}
`;

function modelPath(value?: string) {
  if (value === undefined || value === "") return "";
  if (typeof value !== "string" || !value.startsWith("/") || value.length > 4096 || /[\x00-\x1f]/.test(value)) {
    throw new Error("Enter an absolute speech model path on the SSH host.");
  }
  return value;
}

export class SshVoice {
  constructor(private ssh: SshEnvironments) {}

  status = async (model?: string) => {
    const profile = this.ssh.current;
    if (!profile) return { ready: false, detail: "Open an SSH environment before choosing it for dictation." };
    const host = profile.name, environmentId = profile.id;
    const path = modelPath(model);
    try {
      const session = await this.ssh.connection();
      if (!session || this.ssh.active !== environmentId) return { host, ready: false, detail: "The SSH environment is disconnected." };
      const result = remoteValue<RemoteResult>(await session.exec(login(node(
        source + `const {ready,canInstall,detail,engine}=select(process.argv[1]); ${report}{ready,canInstall,detail,engine}));`, path)), "", 8000));
      return this.ssh.active === environmentId ? { ...result, host, environmentId } : { ready: false, detail: "The SSH environment changed." };
    } catch { return { host, ready: false, detail: "Could not check speech recognition on the SSH host." }; }
  };

  transcribe = async (bytes: ArrayBuffer, options: Partial<VoiceOptions>, signal: AbortSignal) => {
    const id = options.environmentId;
    if (!id || this.ssh.active !== id) throw new Error("The SSH environment changed while recording.");
    const session = await this.ssh.connection();
    if (!session || this.ssh.active !== id) throw new Error("The SSH environment changed while recording.");
    signal.throwIfAborted();
    const device = options.device === "cpu" || options.device === "gpu" ? options.device : "auto";
    const language = typeof options.language === "string" && /^[a-z]{2,3}$/.test(options.language) ? options.language : "auto";
    const speech = source + `
const run=promisify(execFile);
const cancel=new AbortController();
for (const signal of ["SIGTERM","SIGHUP","SIGINT"]) process.once(signal,()=>cancel.abort());
(async()=>{
  const [modelPath,device,language,trim,translate]=process.argv.slice(1);
  const model=select(modelPath);
  if (!model.ready) throw Error(model.detail);
  const bytes=fs.readFileSync(0);
  if (bytes.length<4||bytes.length>18*1024*1024) throw Error("This recording is empty or too large.");
  const format=bytes.readUInt32BE(0)===0x1a45dfa3?"matroska":bytes.subarray(0,4).toString()==="OggS"?"ogg":null;
  if(!format) throw Error("The microphone recording is incomplete.");
  const capture=p.join(state,"ryoni-ssh","speech");
  fs.mkdirSync(capture,{recursive:true,mode:0o700});
  const dir=fs.mkdtempSync(p.join(capture,"capture-"));
  try {
    const raw=p.join(dir,"capture"), wav=p.join(dir,"mono.wav"), output=p.join(dir,"text");
    fs.writeFileSync(raw,bytes,{mode:0o600});
    const silence="silenceremove=start_periods=1:start_duration=0.1:start_threshold=-50dB:start_silence=0.2";
    const filters=trim==="yes"?["-af",silence+",areverse,"+silence+",areverse"]:[];
    const execute=(binary,args,timeout)=>run(binary,args,{timeout,signal:cancel.signal,maxBuffer:2*1024*1024});
    await execute("ffmpeg",["-nostdin","-loglevel","error","-protocol_whitelist","file","-f",format,"-i",raw,...filters,"-t","300","-vn","-ac","1","-ar","16000","-c:a","pcm_s16le",wav],20000);
    let transcript;
    if(model.engine==="whisper") {
      const args=["-m",model.model,"-f",wav,"-l",language,"-otxt","-of",output];
      if(translate==="yes")args.push("--translate");
      try { await execute("whisper-cli",device==="cpu"?[...args,"-ng"]:args,120000); }
      catch(error) {
        if(device!=="auto"||cancel.signal.aborted)throw error;
        await execute("whisper-cli",[...args,"-ng"],120000);
      }
      transcript=fs.readFileSync(output+".txt","utf8");
    } else {
      const args=["--selftest",wav,"--model",model.model,"--device",device];
      if(language!=="auto")args.push("--language",language);
      const reply=await execute("ryoku-dictate",args,120000);
      transcript=reply.stdout;
    }
    ${report}{text:transcript.trim()}));
  } finally { fs.rmSync(dir,{force:true,recursive:true}); }
})().catch(error=>{ console.error(error.code==="ABORT_ERR"?"The remote transcription was canceled.":error.message?.split("\\n")[0]||"Remote transcription failed."); process.exitCode=1; });
`;
    const stdout = await session.exec(login(node(speech, modelPath(options.environmentModelPath), device, language,
      options.trimSilence ? "yes" : "no", options.translate ? "yes" : "no")), Buffer.from(bytes), 270_000, signal);
    return remoteValue<{ text: string }>(stdout).text;
  };

  install = async (signal: AbortSignal) => {
    const host = this.ssh.current?.id;
    const session = await this.ssh.connection();
    if (!host || !session) throw new Error("Open an SSH environment before downloading a speech model.");
    await downloadWhisper(() => {}, signal);
    signal.throwIfAborted();
    await SshFileTransfer.withStage(session, async files => {
      const staged = await files.upload(whisperTinyPath(), signal);
      signal.throwIfAborted();
      if (this.ssh.active !== host) throw new Error("The SSH environment changed.");
      const check = source + `
const crypto=require("node:crypto");
(async()=>{
  const [from,length,expected]=process.argv.slice(1);
  const hash=crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(from)) hash.update(chunk);
  if(fs.statSync(from).size!==Number(length)||hash.digest("hex")!==expected||!ggml(from))throw Error("The SSH host received an invalid model.");
  fs.mkdirSync(models,{recursive:true,mode:0o700});
  const temp=fs.mkdtempSync(p.join(models,".install-"));
  try {
    const ready=p.join(temp,"ready");
    fs.copyFileSync(from,ready,fs.constants.COPYFILE_EXCL);
    fs.chmodSync(ready,0o600);
    try { fs.linkSync(ready,tiny); } catch(error){ if(error.code!=="EEXIST"||!ggml(tiny))throw error; }
  } finally { fs.rmSync(temp,{force:true,recursive:true}); }
})().catch(error=>{console.error(error.message); process.exitCode=1;});
`;
      await session.exec(login(node(check, staged, String(whisperTiny.bytes), whisperTiny.sha256)), "", 45_000, signal);
    });
    return this.status();
  };
}
