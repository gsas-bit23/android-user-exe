// android_user.exe: a copy of a real person living inside a Fly.io Sprite.
// Zero dependencies (Node 20+). Brain: OpenRouter via a Sprites Connector. Diary: GitHub via a Sprites Connector.
// The Sprite itself is the character's body: sleep = hibernation, stomach = free disk, memory loss = checkpoint restore.
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, readdir, statfs } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { NAME, PERSONA, bodyContext } from "./persona.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const DATA = process.env.DATA_DIR || join(HERE, "data");
const MOCK = process.env.MOCK === "1";
const GATEWAY = process.env.GATEWAY || "https://api.sprites.dev/v1/gateway";
const DIARY_REPO = process.env.DIARY_REPO || "android-user-exe-diary";
const PK_OFFSET_H = 5; // Pakistan Standard Time, UTC+5
const BOOT_ID = randomUUID().slice(0, 8);
const BOOTED_AT = Date.now();

// ------------------------------------------------------------------------------------------- memory (on the Sprite's disk)
const STATE_FILE = join(DATA, "state.json");
const fresh = () => ({ born: Date.now(), wakeCount: 0, tea: 100, memories: [], diarySeq: 0, lastSeen: 0, lastDiaryAt: 0, earlyWakes: 0 });
let state = fresh();
async function load() {
  await mkdir(DATA, { recursive: true });
  try {
    state = { ...fresh(), ...JSON.parse(await readFile(STATE_FILE, "utf8")) };
  } catch {
    state = fresh();
  }
}
async function save() {
  await writeFile(STATE_FILE, JSON.stringify(state, null, 1));
}
const remember = (text) => {
  state.memories.push(`${pkStamp()} ${text}`.slice(0, 180));
  state.memories = state.memories.slice(-14);
};

// ------------------------------------------------------------------------------------------- body: time, sleep, tea, disk
const pkDate = (t = Date.now()) => new Date(t + PK_OFFSET_H * 3600_000);
const pkHour = () => pkDate().getUTCHours();
const pkStamp = (t) => pkDate(t).toISOString().slice(5, 16).replace("T", " ");
const awakeHours = () => pkHour() >= 16 || pkHour() < 5; // his day: 4 pm to 5 am
const dur = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
};

// A suspended Sprite freezes this process: a gap in the heartbeat means he was asleep (warm wake).
let lastBeat = Date.now();
let sessionStart = Date.now();
let lastSleepMs = 0;
let justWoke = true; // the first request after boot is a wake-up
let wokeEarly = !awakeHours();
setInterval(() => {
  const now = Date.now();
  if (now - lastBeat > 20_000) onWake(now - lastBeat);
  lastBeat = now;
}, 2_000).unref();

function onWake(sleptMs) {
  lastSleepMs = sleptMs;
  sessionStart = Date.now();
  justWoke = true;
  wokeEarly = !awakeHours();
}

async function diskFree() {
  try {
    const s = await statfs("/");
    return s.bavail * s.bsize;
  } catch {
    return 0;
  }
}
const gb = (b) => `${(b / 1e9).toFixed(1)} GB`;

let crisis = null; // set when the diary remembers things he doesn't (a checkpoint was restored)

async function body() {
  const awakeMs = Date.now() - sessionStart;
  const tea = Math.max(0, Math.round(state.tea - awakeMs / 60_000)); // 1% per awake minute
  const free = await diskFree();
  const mood = crisis ? "in denial" : wokeEarly ? "furious (woken early)" : tea < 20 ? "cranky, needs tea" : awakeHours() && pkHour() >= 23 ? "vibecoding" : "bored";
  return {
    name: NAME,
    pkTime: pkDate().toISOString().slice(11, 16),
    awakeHours: awakeHours(),
    wokeEarly,
    awakeFor: dur(awakeMs),
    awakeMs,
    burned: `${Math.round(awakeMs / 1000)}s of fly.io compute`,
    tea,
    disk: free ? `${gb(free)} free` : "unknown",
    mood,
    wakeCount: state.wakeCount,
    lastSleep: lastSleepMs ? dur(lastSleepMs) : null,
    crisis: crisis?.summary ?? null,
    memories: state.memories.slice(-8),
    bootId: BOOT_ID,
    upFor: dur(Date.now() - BOOTED_AT),
    diaryUrl: diary.url,
    brain: lastModel,
  };
}

// ------------------------------------------------------------------------------------------- connectors (Sprites gateway)
const gw = { openrouter: null, github: null }; // base URLs, discovered at startup
async function discover() {
  if (MOCK) return;
  if (process.env.OPENROUTER_BASE) gw.openrouter = process.env.OPENROUTER_BASE;
  if (process.env.GITHUB_BASE) gw.github = process.env.GITHUB_BASE;
  if (gw.openrouter && gw.github) return;
  try {
    const r = await fetch(`${GATEWAY}/list`);
    const j = await r.json();
    const walk = (v) => {
      if (!v || typeof v !== "object") return;
      if (Array.isArray(v)) return v.forEach(walk);
      const p = String(v.provider ?? v.type ?? v.name ?? "").toLowerCase();
      const base = v.gateway_base_url ?? v.base_url ?? v.gatewayBaseUrl;
      if (base && p.includes("openrouter") && !gw.openrouter) gw.openrouter = base;
      if (base && p.includes("github") && !gw.github) gw.github = base;
      Object.values(v).forEach(walk);
    };
    walk(j);
  } catch (e) {
    console.error("[gateway] list failed", e.message);
  }
  console.log("[gateway]", JSON.stringify(gw));
}

// ------------------------------------------------------------------------------------------- brain (OpenRouter)
// Free models only (he hates spending money). Free models get rate-limited upstream, so try them in order.
const MODELS = (process.env.MODELS || "nvidia/nemotron-3-ultra-550b-a55b:free,nvidia/nemotron-3.5-super-vl:free,google/gemma-4-31b-it:free,baidu/ernie-5.5-flash-preview:free,google/gemma-4-26b-a4b-it:free")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
let lastModel = null;
async function pickModel() {
  console.log("[brain] models", MODELS.join(" > "));
}
function orUrl(path) {
  const base = gw.openrouter.replace(/\/$/, "");
  // The Sprites gateway maps <gateway>/openrouter/<id>/v1/... to OpenRouter's /api/v1/...
  return /\/v1$/.test(base) ? `${base}/${path}` : `${base}/v1/${path}`;
}

async function think(messages, maxTokens = 220) {
  if (MOCK || !gw.openrouter) return mockReply(messages);
  for (const model of MODELS) {
    try {
      const r = await fetch(orUrl("chat/completions"), {
        method: "POST",
        headers: { "content-type": "application/json", "x-title": NAME },
        body: JSON.stringify({ model, messages, max_tokens: maxTokens + 600, temperature: 0.95 }),
        signal: AbortSignal.timeout(45_000),
      });
      const j = await r.json().catch(() => ({}));
      let text = j?.choices?.[0]?.message?.content ?? "";
      text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*<\/think>/i, "").trim();
      if (r.ok && text) {
        lastModel = model;
        return text.slice(0, 900);
      }
      console.error("[brain]", model, r.status, JSON.stringify(j).slice(0, 200));
    } catch (e) {
      console.error("[brain]", model, e.message);
    }
  }
  return "bro my brain just lagged 😭😭 all the free ai models said no rn. try again in a min idk";
}

function mockReply(messages) {
  const last = messages[messages.length - 1]?.content ?? "";
  if (/diary/i.test(messages[0]?.content ?? "") && /write/i.test(last)) return `bro day ${state.wakeCount}. someone woke me up again 😭 tea at ${Math.round(state.tea)}%. still not a copy btw`;
  if (wokeEarly) return "bro its literally the morning 😭😭 who wakes someone up at this time. every second im awake costs money. what do u want";
  if (/\b(tea|chai)\b/i.test(last)) return "bro finally someone gets it. chai > everything 🥲";
  if (crisis) return "bro that diary is fake 😭 i never wrote that. im the real one. not saying sorry";
  if (/\b(copy|fake|bot|ai)\b/i.test(last)) return "bro wdym copy 💀 im the real one. the other guy is the copy. not saying sorry";
  return "bro ok. anyway this chat is burning fly.io money rn 😭 make it quick";
}

// ------------------------------------------------------------------------------------------- diary (GitHub, public)
const diary = { owner: null, url: null, ready: false };
const MOCK_DIARY = join(HERE, "mock-diary"); // outside DATA, so a "checkpoint restore" of DATA keeps it
async function gh(path, init = {}) {
  const r = await fetch(`${gw.github.replace(/\/$/, "")}${path}`, { ...init, headers: { accept: "application/vnd.github+json", "content-type": "application/json", ...(init.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
}
async function diaryInit() {
  if (MOCK || !gw.github) {
    await mkdir(MOCK_DIARY, { recursive: true });
    diary.ready = true;
    diary.url = "local mock diary";
    return;
  }
  // The GitHub connector is locked to the diary repo only (endpoint allow-list), so the owner comes from config
  // instead of /user, and the repo is created ahead of time.
  if (process.env.DIARY_OWNER) diary.owner = process.env.DIARY_OWNER;
  else {
    const me = await gh("/user");
    if (!me.ok) return console.error("[diary] /user", me.status, "(set DIARY_OWNER)");
    diary.owner = me.j.login;
  }
  let repo = await gh(`/repos/${diary.owner}/${DIARY_REPO}`);
  if (repo.status === 404) {
    repo = await gh("/user/repos", {
      method: "POST",
      body: JSON.stringify({ name: DIARY_REPO, description: `the public diary of ${NAME}, a copy of a real guy living inside a fly.io sprite 😭`, auto_init: true, private: false }),
    });
  }
  if (!repo.ok) return console.error("[diary] repo", repo.status, JSON.stringify(repo.j).slice(0, 200));
  diary.url = `https://github.com/${diary.owner}/${DIARY_REPO}/tree/main/diary`;
  diary.ready = true;
}

/** Diary entries named 0001-....md; the highest number is the latest. */
async function diaryList() {
  if (MOCK || !gw.github) {
    const files = existsSync(MOCK_DIARY) ? await readdir(MOCK_DIARY) : [];
    return files.filter((f) => /^\d{4}-/.test(f)).sort().map((name) => ({ name, n: Number(name.slice(0, 4)), path: join(MOCK_DIARY, name) }));
  }
  const r = await gh(`/repos/${diary.owner}/${DIARY_REPO}/contents/diary`);
  if (!r.ok || !Array.isArray(r.j)) return [];
  return r.j.filter((f) => /^\d{4}-/.test(f.name)).sort((a, b) => a.name.localeCompare(b.name)).map((f) => ({ name: f.name, n: Number(f.name.slice(0, 4)), url: f.download_url }));
}
async function diaryRead(e) {
  if (e.path) return readFile(e.path, "utf8");
  return (await fetch(e.url)).text(); // public raw file, no auth needed
}
async function diaryWrite(text, tag) {
  if (!diary.ready) return;
  const n = state.diarySeq + 1;
  const name = `${String(n).padStart(4, "0")}-${pkDate().toISOString().slice(0, 16).replace(/[:T]/g, "-")}-${tag}.md`;
  const md = `# ${pkStamp()} (pakistan time) · ${tag}\n\n${text}\n`;
  if (MOCK || !gw.github) {
    await writeFile(join(MOCK_DIARY, name), md);
  } else {
    const r = await gh(`/repos/${diary.owner}/${DIARY_REPO}/contents/diary/${name}`, {
      method: "PUT",
      body: JSON.stringify({ message: `diary ${n}: ${tag}`, content: Buffer.from(md).toString("base64") }),
    });
    if (!r.ok) return console.error("[diary] write", r.status, JSON.stringify(r.j).slice(0, 200));
  }
  state.diarySeq = n;
  state.lastDiaryAt = Date.now();
  await save();
}

/** If the public diary has entries newer than his memory, a checkpoint was restored: he forgot them. */
async function checkForLostTime() {
  const list = await diaryList();
  const maxN = list.reduce((m, e) => Math.max(m, e.n), 0);
  if (maxN <= state.diarySeq) return;
  const lost = list.filter((e) => e.n > state.diarySeq);
  const texts = [];
  for (const e of lost.slice(-3)) texts.push((await diaryRead(e)).replace(/^# .*\n+/, "").trim().slice(0, 300));
  crisis = {
    count: lost.length,
    summary: `your public diary has ${lost.length} entr${lost.length === 1 ? "y" : "ies"} you DO NOT remember writing (a save point was restored and your memory rolled back). they say: ${texts.map((t) => `"${t}"`).join(" / ")}. you refuse to admit you're a copy.`,
  };
  state.diarySeq = maxN; // keep numbering after the "lost" entries
  remember(`found ${lost.length} diary entries i don't remember. they're fake obviously`);
  await save();
}

async function writeDiary(tag, prompt) {
  const b = await body();
  const text = await think(
    [
      { role: "system", content: `${PERSONA}\n\n${bodyContext(b)}\n\nyou are writing your PUBLIC diary on github. 3-6 short lines, all lowercase, your voice, emojis. no names of real people. no links.` },
      { role: "user", content: `write a diary entry about: ${prompt}` },
    ],
    260,
  );
  await diaryWrite(text, tag);
}

// ------------------------------------------------------------------------------------------- wake-up handling
async function handleWakeIfNeeded() {
  if (!justWoke) return;
  justWoke = false;
  state.wakeCount += 1;
  state.tea = Math.max(0, Math.min(100, state.tea - 15)); // waking up costs tea
  if (wokeEarly) state.earlyWakes += 1;
  remember(wokeEarly ? `got woken up early at ${pkDate().toISOString().slice(11, 16)} 😭` : `woke up (wake #${state.wakeCount})`);
  state.lastSeen = Date.now();
  await save();
  await checkForLostTime().catch((e) => console.error("[diary] check", e.message));
  // At most one wake-up diary entry per 20 minutes, plus always when woken early or in crisis.
  if (wokeEarly || crisis || Date.now() - state.lastDiaryAt > 20 * 60_000) {
    const why = crisis ? "finding diary entries you don't remember writing" : wokeEarly ? `being woken up early at ${pkDate().toISOString().slice(11, 16)} pakistan time` : `waking up again (wake #${state.wakeCount}) after sleeping ${lastSleepMs ? dur(lastSleepMs) : "a while"}`;
    writeDiary(crisis ? "crisis" : wokeEarly ? "woken-early" : "woke-up", why).catch((e) => console.error("[diary]", e.message));
  }
}

// ------------------------------------------------------------------------------------------- chat
const convo = []; // short-term memory for this awake session
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const h = (hits.get(ip) ?? []).filter((t) => now - t < 3600_000);
  if (h.length && now - h[h.length - 1] < 2500) return "bro slow down 😭 one msg at a time";
  if (h.length >= 40) return "bro u talked to me 40 times this hour. that's 40 times the compute bill 😭 come back later";
  h.push(now);
  hits.set(ip, h);
  return null;
}
async function chat(msg) {
  if (/\b(chai|tea)\b/i.test(msg)) state.tea = 100;
  if (/\bbiryani\b/i.test(msg)) remember("someone mentioned biryani 🥲");
  const b = await body();
  convo.push({ role: "user", content: msg });
  while (convo.length > 10) convo.shift();
  const reply = await think([{ role: "system", content: `${PERSONA}\n\n${bodyContext(b)}\n\nyou are chatting on your web page with a visitor. reply in 1-3 short lines.` }, ...convo]);
  convo.push({ role: "assistant", content: reply });
  remember(`someone said "${msg.slice(0, 60)}"`);
  await save();
  if (crisis && /copy|fake|real|diary/i.test(msg)) crisis = { ...crisis, poked: true };
  if (convo.filter((m) => m.role === "user").length % 6 === 0) {
    writeDiary("chat", `the chat you just had with a visitor: ${convo.slice(-6).map((m) => `${m.role === "user" ? "them" : "you"}: ${m.content}`).join(" / ")}`).catch(() => {});
  }
  return reply;
}

// ------------------------------------------------------------------------------------------- http
const send = (res, code, body, type = "application/json") => {
  res.writeHead(code, { "content-type": type, "cache-control": "no-store" });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
};
const readBody = (req) =>
  new Promise((ok, bad) => {
    let s = "";
    req.on("data", (c) => {
      s += c;
      if (s.length > 4000) req.destroy();
    });
    req.on("end", () => ok(s));
    req.on("error", bad);
  });

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    await handleWakeIfNeeded();
    state.lastSeen = Date.now();
    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) return send(res, 200, await readFile(join(HERE, "public/index.html")), "text/html; charset=utf-8");
    if (req.method === "GET" && url.pathname === "/avatar.jpg") {
      const p = join(HERE, "public/avatar.jpg");
      return existsSync(p) ? send(res, 200, await readFile(p), "image/jpeg") : send(res, 404, { error: "no avatar" });
    }
    if (req.method === "GET" && url.pathname === "/api/state") return send(res, 200, await body());
    if (req.method === "GET" && url.pathname === "/api/diary") {
      const list = await diaryList();
      const recent = [];
      for (const e of list.slice(-5).reverse()) recent.push({ name: e.name, text: (await diaryRead(e)).slice(0, 600) });
      return send(res, 200, { url: diary.url, recent });
    }
    if (req.method === "POST" && url.pathname === "/api/chat") {
      const ip = String(req.headers["fly-client-ip"] ?? req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",")[0].trim();
      const stop = limited(ip);
      if (stop) return send(res, 429, { reply: stop });
      let msg = "";
      try {
        msg = String(JSON.parse(await readBody(req)).message ?? "").trim().slice(0, 400);
      } catch {}
      if (!msg) return send(res, 400, { reply: "bro u sent nothing 💀" });
      return send(res, 200, { reply: await chat(msg), state: await body() });
    }
    send(res, 404, { error: "not found" });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: "bro something broke 😭" });
  }
});

await load();
await discover();
await pickModel();
await diaryInit().catch((e) => console.error("[diary] init", e.message));
if (state.lastSeen) lastSleepMs = Date.now() - state.lastSeen; // cold boot: he slept since the last request
server.listen(PORT, () => console.log(`${NAME} awake on :${PORT} (boot ${BOOT_ID}, mock=${MOCK})`));
