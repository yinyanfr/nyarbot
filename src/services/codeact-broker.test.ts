import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { createCodeActBroker, runDocker, sandboxArgs, SANDBOX_IMAGE } from "./codeact-broker.js";
import { TELEGRAM_FILE_MAX_BYTES } from "../libs/codeact-limits.js";

test("file imports use only bounded stdin and generated sandbox paths, never host copies", async (t) => {
  const calls: { args: string[]; input: string }[] = [];
  const broker = createCodeActBroker(async (args, input = "") => {
    calls.push({ args, input });
    return {
      exitCode: 0,
      stdout: args[0] === "inspect" ? "true" : "",
      stderr: "",
      truncated: false,
    };
  });
  t.after(() => broker.close());
  const { id } = (await broker.dispatch({ action: "create" })) as { id: string };
  const data = Buffer.from([0, 255, 10]).toString("base64");
  const first = await broker.dispatch({ action: "import", id, data, path: "/etc/secret" });
  assert.ok("path" in first && /^\/work\/attachment-[a-f0-9-]{36}$/.test(first.path));
  assert.equal(calls[1]?.input, data);
  assert.ok(calls[1]?.args.includes("-I"));
  assert.ok(
    !calls.some(({ args }) => args.some((arg) => /\/etc\/secret|--mount|--volume/.test(arg))),
  );
  for (const invalid of [
    "!",
    "YQ=",
    "YR==",
    123,
    "x".repeat(4 * Math.ceil(TELEGRAM_FILE_MAX_BYTES / 3) + 1),
  ]) {
    await assert.rejects(broker.dispatch({ action: "import", id, data: invalid }), /无效/);
  }
  await broker.dispatch({ action: "import", id, data });
  await broker.dispatch({ action: "import", id, data });
  await assert.rejects(broker.dispatch({ action: "import", id, data }), /预算/);
  assert.equal(calls.filter(({ args }) => args[0] === "exec").length, 3);
  await broker.dispatch({ action: "destroy", id });
  await assert.rejects(broker.dispatch({ action: "import", id, data }), /失效/);
});

test("file imports enforce aggregate byte budgets and destroy workers on transfer failure", async (t) => {
  let fail = false;
  const broker = createCodeActBroker(async (args) => ({
    exitCode: fail && args[0] === "exec" ? 1 : 0,
    stdout: args[0] === "inspect" ? "true" : "",
    stderr: "",
    truncated: false,
  }));
  t.after(() => broker.close());
  const { id } = (await broker.dispatch({ action: "create" })) as { id: string };
  const data = Buffer.alloc(TELEGRAM_FILE_MAX_BYTES).toString("base64");
  await broker.dispatch({ action: "import", id, data });
  await broker.dispatch({ action: "import", id, data });
  await assert.rejects(broker.dispatch({ action: "import", id, data: "YQ==" }), /预算/);
  await broker.dispatch({ action: "destroy", id });
  const next = (await broker.dispatch({ action: "create" })) as { id: string };
  fail = true;
  await assert.rejects(broker.dispatch({ action: "import", id: next.id, data: "YQ==" }), /传入/);
  await assert.rejects(broker.dispatch({ action: "execute", id: next.id, command: "ls" }), /失效/);
});

test("shutdown waits for in-flight creation before destroying and rejects new work", async () => {
  let finish!: () => void;
  const ready = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const calls: string[] = [];
  const broker = createCodeActBroker(async (args) => {
    calls.push(args[0]!);
    if (args[0] === "run") await ready;
    return { exitCode: 0, stdout: "", stderr: "", truncated: false };
  });
  const create = broker.dispatch({ action: "create" });
  const close = broker.close();
  await assert.rejects(broker.dispatch({ action: "create" }), /关闭/);
  assert.deepEqual(calls, ["run"]);
  finish();
  await Promise.all([create, close]);
  assert.deepEqual(calls, ["run", "rm"]);
});

test("worker configuration is offline, gVisor-only, bounded and has no external mounts", () => {
  const args = sandboxArgs("test");
  assert.deepEqual(args.slice(-2), ["sleep", "900"]);
  for (const required of [
    "--network=none",
    "--runtime=runsc",
    "--read-only",
    "--cap-drop=ALL",
    "--memory=2g",
    "--pids-limit=64",
    "--user=65534:65534",
    "--pull=never",
  ])
    assert.ok(args.includes(required));
  assert.ok(!args.some((arg) => /--volume|--mount|--privileged|docker.sock|\/app\/data/.test(arg)));
});

test("broker uses a 120-second command deadline while retaining the import deadline", async (t) => {
  const deadlines: number[] = [];
  const broker = createCodeActBroker(async (args, _input, timeoutMs) => {
    if (args[0] === "exec") deadlines.push(timeoutMs!);
    return {
      exitCode: 0,
      stdout: args[0] === "inspect" ? "true" : "",
      stderr: "",
      truncated: false,
    };
  });
  t.after(() => broker.close());
  const { id } = (await broker.dispatch({ action: "create" })) as { id: string };
  await broker.dispatch({ action: "execute", id, command: "echo ok" });
  await broker.dispatch({ action: "import", id, data: Buffer.from("ok").toString("base64") });
  assert.deepEqual(deadlines, [120_000, 25_000]);
});

test("broker bounds concurrency, accepts code only on stdin, destroys timed-out sessions", async (t) => {
  const calls: { args: string[]; input: string }[] = [];
  let timeout = false;
  const broker = createCodeActBroker(async (args, input = "") => {
    calls.push({ args, input });
    if (args[0] === "exec" && timeout) throw new Error("timeout");
    return {
      exitCode: 0,
      stdout: args[0] === "inspect" ? "true" : "42",
      stderr: "",
      truncated: false,
    };
  });
  t.after(() => broker.close());
  const { id } = (await broker.dispatch({ action: "create" })) as { id: string };
  await assert.rejects(broker.dispatch({ action: "create" }), /正在使用/);
  await assert.rejects(
    broker.dispatch({ action: "execute", id: "host;id", command: "ls" }),
    /失效/,
  );
  const command = "python - <<'PY'\nprint(6 * 7)\nPY";
  assert.equal(
    ((await broker.dispatch({ action: "execute", id, command })) as { stdout: string }).stdout,
    "42",
  );
  assert.equal(calls[1]?.input, command);
  assert.ok(!calls[1]?.args.includes(command));
  await assert.rejects(
    broker.dispatch({ action: "execute", id, command: "x".repeat(16_001) }),
    /无效/,
  );
  timeout = true;
  await assert.rejects(broker.dispatch({ action: "execute", id, command: "sleep 99" }), /timeout/);
  assert.ok(calls.some((c) => c.args[0] === "rm"));
  await assert.rejects(broker.dispatch({ action: "execute", id, command }), /失效/);
});

test("failed isolation startup never falls back to host execution", async () => {
  const calls: string[][] = [];
  const broker = createCodeActBroker(async (args) => {
    calls.push(args);
    return { exitCode: args[0] === "run" ? 1 : 0, stdout: "", stderr: "", truncated: false };
  });
  await assert.rejects(broker.dispatch({ action: "create" }), /runsc/);
  assert.deepEqual(
    calls.map((args) => args[0]),
    ["run", "rm"],
  );
});

for (const trigger of ["destroy", "ttl", "timeout"] as const) {
  test(`failed ${trigger} cleanup retries with capped backoff and keeps the sandbox unusable`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    let removals = 0;
    let recovered = false;
    const broker = createCodeActBroker(async (args) => {
      if (args[0] === "exec") throw new Error("execution timeout");
      if (args[0] === "rm") {
        removals++;
        if (!recovered) {
          if (removals % 2 === 0) throw new Error("Docker timeout");
          return { exitCode: 1, stdout: "", stderr: "temporary daemon error", truncated: false };
        }
      }
      return { exitCode: 0, stdout: "", stderr: "", truncated: false };
    });
    t.after(async () => {
      recovered = true;
      await broker.close();
    });
    const { id } = (await broker.dispatch({ action: "create" })) as { id: string };
    if (trigger === "ttl") {
      t.mock.timers.tick(900_000);
      await setImmediate();
    } else {
      await assert.rejects(
        broker.dispatch(
          trigger === "destroy"
            ? { action: "destroy", id }
            : { action: "execute", id, command: "sleep 99" },
        ),
        trigger === "timeout" ? /execution timeout/ : /清理失败/,
      );
    }
    assert.equal(removals, 1);
    for (const delay of [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
      await assert.rejects(broker.dispatch({ action: "create" }), /正在使用/);
      await assert.rejects(
        broker.dispatch({ action: "execute", id, command: "echo unsafe" }),
        /失效/,
      );
      const before: number = removals;
      t.mock.timers.tick(delay - 1);
      await setImmediate();
      assert.equal(removals, before);
      t.mock.timers.tick(1);
      await setImmediate();
      assert.equal(removals, before + 1);
    }
    recovered = true;
    t.mock.timers.tick(30_000);
    await setImmediate();
    await assert.rejects(broker.dispatch({ action: "execute", id, command: "echo stale" }), /失效/);
    const replacement = (await broker.dispatch({ action: "create" })) as { id: string };
    assert.notEqual(replacement.id, id);
    const before = removals;
    t.mock.timers.tick(30_000);
    await setImmediate();
    assert.equal(removals, before);
  });
}

test("ordinary command errors do not invalidate a running worker", async (t) => {
  const broker = createCodeActBroker(async (args) => ({
    exitCode: args[0] === "exec" ? 1 : 0,
    stdout: args[0] === "inspect" ? "true" : "",
    stderr: args[0] === "exec" ? "command failed" : "",
    truncated: false,
  }));
  t.after(() => broker.close());
  const { id } = (await broker.dispatch({ action: "create" })) as { id: string };
  for (let i = 0; i < 2; i++) {
    const result = await broker.dispatch({ action: "execute", id, command: "false" });
    assert.equal("exitCode" in result && result.exitCode, 1);
  }
});

for (const state of ["stopped", "missing", "unavailable"] as const) {
  test(`worker ${state} invalidates the session instead of exposing runtime EOF`, async (t) => {
    const broker = createCodeActBroker(async (args) => ({
      exitCode: args[0] === "exec" ? 128 : args[0] === "inspect" && state !== "stopped" ? 1 : 0,
      stdout: args[0] === "inspect" ? "false" : "",
      stderr: args[0] === "exec" ? "containerManager.WaitPID failed: EOF" : "",
      truncated: false,
    }));
    t.after(() => broker.close());
    const { id } = (await broker.dispatch({ action: "create" })) as { id: string };
    await assert.rejects(
      broker.dispatch({ action: "execute", id, command: "fork-pressure" }),
      /沙盒已终止.*失效/,
    );
    await assert.rejects(broker.dispatch({ action: "execute", id, command: "echo stale" }), /失效/);
    await broker.dispatch({ action: "destroy", id });
    await broker.dispatch({ action: "create" });
  });
}

test("auto-removal races retain the slot until inspect confirms absence", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let absent = false;
  const broker = createCodeActBroker(async (args) => {
    if (args[0] === "exec")
      return { exitCode: 128, stdout: "", stderr: "runtime EOF", truncated: false };
    if (args[0] === "rm")
      return {
        exitCode: 1,
        stdout: "",
        stderr: "removal of container is already in progress",
        truncated: false,
      };
    if (args[0] === "inspect")
      return {
        exitCode: absent ? 1 : 0,
        stdout: absent ? "" : args.includes("--format={{.State.Running}}") ? "false" : "{}",
        stderr: absent ? `Error: No such object: ${args.at(-1)}` : "",
        truncated: false,
      };
    return { exitCode: 0, stdout: "", stderr: "", truncated: false };
  });
  t.after(async () => {
    absent = true;
    await broker.close();
  });
  const { id } = (await broker.dispatch({ action: "create" })) as { id: string };
  await assert.rejects(
    broker.dispatch({ action: "execute", id, command: "fork-pressure" }),
    /沙盒已终止/,
  );
  await assert.rejects(broker.dispatch({ action: "create" }), /正在使用/);
  await assert.rejects(broker.dispatch({ action: "execute", id, command: "echo stale" }), /失效/);
  t.mock.timers.tick(1_000);
  await setImmediate();
  await assert.rejects(broker.dispatch({ action: "create" }), /正在使用/);
  absent = true;
  t.mock.timers.tick(2_000);
  await setImmediate();
  const replacement = (await broker.dispatch({ action: "create" })) as { id: string };
  assert.notEqual(replacement.id, id);
});

test("startup error survives a simultaneous cleanup failure", async (t) => {
  let recovered = false;
  const broker = createCodeActBroker(async (args) => ({
    exitCode: recovered ? 0 : 1,
    stdout: "",
    stderr: args[0] === "inspect" ? "Docker unavailable" : "",
    truncated: false,
  }));
  t.after(async () => {
    recovered = true;
    await broker.close();
  });
  await assert.rejects(broker.dispatch({ action: "create" }), /检查 runsc/);
  await assert.rejects(broker.dispatch({ action: "create" }), /正在使用/);
});

test(
  "real gVisor sandbox: runtimes, libraries, network and filesystem isolation",
  { skip: process.env.CODEACT_INTEGRATION !== "1" },
  async (t) => {
    // Test an immutable candidate image without retagging production's worker.
    const broker = createCodeActBroker((args, input, timeoutMs) =>
      runDocker(
        args.map((arg) => (arg === SANDBOX_IMAGE ? (process.env.CODEACT_TEST_IMAGE ?? arg) : arg)),
        input,
        timeoutMs,
      ),
    );
    t.after(() => broker.close());
    const { id } = (await broker.dispatch({ action: "create" })) as { id: string };
    const imported = (await broker.dispatch({
      action: "import",
      id,
      data: Buffer.from([0, 255, 10]).toString("base64"),
    })) as { path: string };
    const result = (await broker.dispatch({
      action: "execute",
      id,
      command: `node -e "console.log(6*7)"
python - <<'PY'
import os, shutil, socket, sqlite3, numpy, sympy, simpy
import pypdf, docx, openpyxl, pptx, PIL, bs4, defusedxml
from ebooklib import epub
import json, subprocess
assert open('${imported.path}', 'rb').read() == bytes([0,255,10])
assert all(shutil.which(name) for name in ('file','jq','unzip','7z','ffmpeg','ffprobe','safe-extract','read-epub'))
protocols = subprocess.check_output(['ffmpeg', '-hide_banner', '-protocols'], text=True).split()
assert 'file' in protocols and 'pipe' in protocols
assert not {'http','https','tcp','tls','udp','rtmp','rist','srt'} & set(protocols)
packages = subprocess.check_output(['dpkg-query', '-W', '-f=\${Package}\\n'], text=True).split()
assert not {'libxml2','libmbedcrypto16','librist4'} & set(packages)
from lxml import etree
assert etree.LIBXML_VERSION >= (2, 11, 0)
import wave
with wave.open('/work/sound.wav', 'wb') as audio:
    audio.setnchannels(1)
    audio.setsampwidth(2)
    audio.setframerate(48000)
    audio.writeframes(bytes(9600))
subprocess.run(['ffmpeg','-v','error','-i','/work/sound.wav','-c:a','libopus','/work/sound.ogg'], check=True)
open('/work/frame.rgb','wb').write(bytes(16 * 16 * 3))
subprocess.run(['ffmpeg','-v','error','-f','rawvideo','-pixel_format','rgb24','-video_size','16x16',
                '-i','/work/frame.rgb','-frames:v','1','-c:v','libx264','/work/video.mp4'], check=True)
for path, codec in (('/work/sound.ogg', 'opus'), ('/work/video.mp4', 'h264')):
    probe = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries',
                                               'stream=codec_name','-of','json',path]))
    assert probe['streams'][0]['codec_name'] == codec
book = epub.EpubBook()
book.set_identifier('test')
book.set_title('Test Book')
book.set_language('en')
chapter = epub.EpubHtml(title='Chapter', file_name='chapter.xhtml')
chapter.content = '<h1>Hello EPUB</h1>'
book.add_item(chapter)
book.add_item(epub.EpubNav())
book.add_item(epub.EpubNcx())
book.toc = [chapter]
book.spine = [chapter]
epub.write_epub('/work/test.epub', book)
parsed = json.loads(subprocess.check_output(['read-epub', '/work/test.epub']))
assert parsed['metadata']['title'] == 'Test Book'
assert 'Hello EPUB' in parsed['chapters'][0]
assert os.getuid() == 65534
assert sqlite3.sqlite_version_info >= (3, 42, 0)
assert sqlite3.connect(':memory:').execute('select 6 * 7').fetchone()[0] == 42
assert all(shutil.which(name) is None for name in ('curl', 'npm', 'npx', 'corepack', 'yarn', 'pip', 'pip3'))
assert not os.path.exists('/app/data')
assert not os.path.exists('/var/run/docker.sock')
assert not any('KEY' in k or 'TOKEN' in k for k in os.environ)
try:
    socket.create_connection(('1.1.1.1', 443), timeout=1)
    raise AssertionError('network available')
except OSError:
    pass
try:
    open('/outside', 'w')
    raise AssertionError('root writable')
except OSError:
    pass
open('/work/result', 'w').write(str(sympy.factorial(10)))
print(numpy.arange(3).sum())
PY`,
    })) as { exitCode: number; stdout: string; stderr: string };
    assert.equal(result.exitCode, 0, result.stderr);
    assert.match(result.stdout, /42/);
    const again = (await broker.dispatch({
      action: "execute",
      id,
      command: "cat /work/result",
    })) as { stdout: string };
    assert.equal(again.stdout, "3628800");
  },
);

test(
  "real PID pressure: contained failure, cleanup, neighbour health and new-session recovery",
  { skip: process.env.CODEACT_INTEGRATION !== "1", timeout: 60_000 },
  async (t) => {
    const broker = createCodeActBroker(runDocker);
    const neighbour = `nyarbot-codeact-neighbour-${randomUUID()}`;
    t.after(async () => {
      try {
        await broker.close();
      } finally {
        await runDocker(["rm", "-f", neighbour]);
      }
    });
    const neighbourArgs = sandboxArgs(randomUUID());
    neighbourArgs[neighbourArgs.indexOf("--name") + 1] = neighbour;
    const started = await runDocker(neighbourArgs);
    assert.equal(started.exitCode, 0, started.stderr);
    const { id } = (await broker.dispatch({ action: "create" })) as { id: string };
    let terminated = false;
    try {
      const result = await broker.dispatch({
        action: "execute",
        id,
        command: `python - <<'PY'
import os, signal, time
children = []
try:
    for _ in range(100):
        try:
            pid = os.fork()
        except OSError:
            break
        if pid == 0:
            time.sleep(3)
            os._exit(0)
        children.append(pid)
    print('forked=' + str(len(children)), flush=True)
finally:
    for pid in children:
        try:
            os.kill(pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    for pid in children:
        os.waitpid(pid, 0)
PY`,
      });
      assert.ok("stdout" in result && /forked=\d+/.test(result.stdout), JSON.stringify(result));
    } catch (err) {
      assert.match(String(err), /沙盒已终止|沙盒执行超时/);
      terminated = true;
    }
    if (terminated) {
      await assert.rejects(
        broker.dispatch({ action: "execute", id, command: "echo stale" }),
        /失效/,
      );
    } else {
      await broker.dispatch({ action: "destroy", id });
    }
    let replacement: { id: string } | undefined;
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        replacement = (await broker.dispatch({ action: "create" })) as { id: string };
        break;
      } catch (err) {
        assert.match(String(err), /正在使用/);
        await delay(1_000);
      }
    }
    assert.ok(replacement, "cleanup must release the slot within the retry budget");
    const old = await runDocker(["ps", "-aq", "--filter", `name=nyarbot-codeact-${id}`]);
    assert.equal(old.exitCode, 0, old.stderr);
    assert.equal(old.stdout.trim(), "");
    const healthy = await runDocker(["exec", neighbour, "node", "-e", "console.log(42)"]);
    assert.equal(healthy.exitCode, 0, healthy.stderr);
    assert.equal(healthy.stdout.trim(), "42");
    const result = await broker.dispatch({
      action: "execute",
      id: replacement.id,
      command: "echo 42",
    });
    assert.ok("stdout" in result && result.stdout.trim() === "42");
  },
);
