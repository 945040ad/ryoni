import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { attachmentContext } from "../engine/src/attachment-context";
import { clipboardVideo, sampleVideo } from "./electron/video-frames.mjs";
import { videoUri } from "./src/chat-images-api";
import { readDraftMedia, writeDraftMedia } from "./src/components/composer-media-recovery";

test("only an explicit local video or a resolved Recent video is a video attachment", async () => {
  const uri = "recent:///a24b83";
  const path = "/tmp/A #1 video.mp4";
  const local = pathToFileURL(path).href;
  assert.equal(videoUri(uri), uri);
  assert.equal(videoUri(local), local);
  for (const value of ["see " + uri, "file:///tmp/text.txt", "file://host/video.mp4", "https://site/video.mp4", local + "\n" + local]) {
    assert.equal(videoUri(value), undefined);
  }
  assert.deepEqual(await clipboardVideo([local]), { path });
  assert.deepEqual(await clipboardVideo(["copy\n" + uri], async candidate => {
    assert.equal(candidate, uri);
    return local;
  }), { path });
  for (const target of ["file:///tmp/notes.txt", "sftp://host/n.mp4", "file://host/v.mp4", undefined]) {
    assert.equal(await clipboardVideo([uri], async () => target), undefined);
  }
  assert.equal(await clipboardVideo([uri], async () => { throw new Error("Unavailable"); }), undefined);
});

test("original audio/video, sampled preview, recovered draft and both chat histories stay paired", async t => {
  const dir = await mkdtemp(join(tmpdir(), "ryoni-attachment-test-"));
  const engine = process.env.RYONI_ENGINE_HOME;
  process.env.RYONI_ENGINE_HOME = dir;
  t.after(async () => {
    if (engine) process.env.RYONI_ENGINE_HOME = engine;
    else delete process.env.RYONI_ENGINE_HOME;
    Reflect.deleteProperty(globalThis, "window");
    await rm(dir, { recursive: true, force: true });
  });
  const { savedChatImage, saveChatImages, messageTextWithImages } = await import("../engine/src/chat-images");
  const { nativeTranscript } = await import("../engine/src/chat/transcript");
  const path = join(dir, 'Clip "A" #1.mp4');
  execFileSync("ffmpeg", ["-v", "error", "-nostdin", "-f", "lavfi", "-i", "testsrc2=duration=1:size=160x90:rate=24",
    "-f", "lavfi", "-i", "sine=frequency=420:duration=1", "-c:v", "mpeg4", "-c:a", "aac", "-shortest", "-threads", "1", path]);
  const bytes = await readFile(path);
  const directory = join(dir, "videos");
  const preview = await sampleVideo({ path }, directory);
  assert.equal(preview.path, path);
  assert.equal(preview.size, bytes.length);
  assert.equal(preview.frames.length, 6);
  assert.ok(preview.frames.every(frame => frame.data.startsWith("/9j/")));
  const virtual = await sampleVideo({ bytes: Uint8Array.from(bytes).buffer, name: "virtual.mp4" }, directory);
  assert.ok(virtual.path?.startsWith(directory + "/"));
  assert.deepEqual(await readFile(virtual.path!), bytes);
  assert.equal((await stat(virtual.path!)).mode & 0o777, 0o600);
  const remote = await sampleVideo({ path });
  assert.equal(remote.frames.length, 6);
  assert.equal(remote.path, undefined);

  const still = { name: "photo.jpg", mimeType: "image/jpeg", data: preview.frames[0].data };
  const movie = { ...still, id: "clip", size: preview.size, name: preview.name, videoPath: preview.path, data: preview.frames[1].data };
  const values = new Map<string, string>();
  Object.assign(globalThis, { window: { ryoni: { desktopRecovery: (key: string, value?: string) => {
    if (value === undefined) return values.get(key);
    values.set(key, value);
    return true;
  } } } });
  writeDraftMedia("chat", [{ id: movie.id, offset: 5 }], [movie]);
  assert.deepEqual(readDraftMedia("chat"), [{ image: movie, offset: 5 }]);
  const images = [still, movie];
  const context = await attachmentContext("Existing mention", images);
  assert.ok(context.includes("Existing mention\nOriginal video for preview 2"));
  assert.ok(context.includes(JSON.stringify(path)));
  const attachments = await saveChatImages(images);
  const [photo, clip] = attachments.map(item => item.ref);
  assert.equal(photo.videoPath, undefined);
  assert.equal(clip.videoPath, path);
  assert.equal(await savedChatImage(clip), movie.data);
  assert.ok(messageTextWithImages({ text: "compress", images: [clip] }).includes(JSON.stringify(path)));
  for (const prompt of ["compress", ""]) {
    const text = (prompt + "\n\n<ryoni-mentions>\n" + context + "\n</ryoni-mentions>").trim();
    const [message] = nativeTranscript([{ role: "user", content: [{ type: "text", text }, ...attachments.map(item => item.block)] }], "test");
    assert.equal(message.text, prompt);
    assert.equal(message.images?.[0].videoPath, undefined);
    assert.deepEqual(message.images?.[1], clip);
  }
  const file = { id: "file", name: "linked file", size: bytes.length, path };
  assert.ok((await attachmentContext(undefined, [], [file])).includes(JSON.stringify(path)));
  await assert.rejects(attachmentContext(undefined, [], [{ ...file, path: undefined }]), /File path unavailable/);
  await rm(path);
  await assert.rejects(attachmentContext(undefined, [movie]), /Reattach/);
  await assert.rejects(attachmentContext(undefined, [{ ...movie, videoPath: "recent:///hash" }]), /Reattach/);
});
