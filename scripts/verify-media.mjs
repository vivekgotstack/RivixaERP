// Run from the repository root after packaging both Java apps. Only starts disposable demo processes.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin", "java") : "java";
const token = randomBytes(32).toString("hex");
const processes = new Set();

// Let the OS allocate a port and wait for Spring to report the real URL.
async function start(project, options = []) {
  const dir = join(project, "target");
  const jars = readdirSync(dir).filter(name => name.endsWith(".jar"));
  assert.equal(jars.length, 1, "Expected a single executable jar in " + dir);
  const child = spawn(java, ["-jar", join(dir, jars[0]), "--spring.profiles.active=demo",
    "--server.address=127.0.0.1", "--server.port=0", ...options], {
    env: { ...process.env, RIVIXA_MEDIA_TOKEN: token }, windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
  });
  processes.add(child);
  const url = await new Promise((resolve, reject) => {
    let log = "";
    const timer = setTimeout(() => reject(new Error(project + " startup timed out\n" + log)), 90000);
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("exit", () => { clearTimeout(timer); reject(new Error(project + " exited\n" + log)); });
    child.stdout.on("data", chunk => {
      log = (log + chunk).slice(-5000);
      const match = log.match(/Tomcat started on port (\d+)/);
      if (match && log.includes("Started ") && log.includes("Application in ")) {
        clearTimeout(timer);
        resolve("http://127.0.0.1:" + match[1]);
      }
    });
  });
  console.log(project + " ready on " + url);
  return { child, url };
}

async function stop(child) {
  if (child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill();
    await exited;
  }
  processes.delete(child);
}

try {
  const media = await start("media-service");
  const erp = await start("backend", ["--RIVIXA_MEDIA_URL=" + media.url]);
  let cookie = "";
  let csrf = "";
  // Replay the same session cookie and CSRF exchange as the web client.
  async function api(path, body, expected = 200) {
    const response = await fetch(erp.url + "/api/" + path, {
      method: body ? "POST" : "GET", body, signal: AbortSignal.timeout(12000),
      headers: { Cookie: cookie, "X-CSRF-TOKEN": csrf },
    });
    const next = response.headers.get("set-cookie");
    if (next) cookie = next.split(";")[0];
    assert.equal(response.status, expected, path + " returned " + response.status);
    return response;
  }

  csrf = (await (await api("session")).json()).csrf;
  await api("login", new URLSearchParams({ username: "manager", password: "rivixa-demo" }), 204);
  const session = await (await api("session")).json();
  csrf = session.csrf;
  assert.equal(session.user.administrator, true);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  function slide() {
    const form = new FormData();
    form.set("title", "Service check");
    form.set("image", new Blob([png], { type: "image/png" }), "sample.png");
    return form;
  }
  await api("team/aids", slide(), 204);
  const library = async () => (await api("team?kind=AID")).json();
  const [entry] = await library();
  const route = "team/aids/" + entry.id;
  const preview = await api(route + "?preview=true");
  assert.equal(preview.headers.get("content-type"), "image/jpeg");
  assert.ok((await preview.arrayBuffer()).byteLength > 0);
  console.log("Authenticated upload and preview passed");
  // The first upload must stay readable even when a later upload fails.
  await stop(media.child);
  await api("team/aids", slide(), 503);
  assert.equal((await library()).length, 1);
  assert.deepEqual(Buffer.from(await (await api(route)).arrayBuffer()), png);
  await api(route + "?preview=true");
  await api("reports?ending=" + session.today);
  await api("insights/" + session.today.slice(0, 7));
  console.log("Media offline: failed upload left no record. Stored slides, reports and dashboard available.");
} finally {
  await Promise.all(Array.from(processes, stop));
}
