// Run inside the Sprite: list free OpenRouter models and try one chat call through the connector.
const base = process.argv[2];
const j = await (await fetch(`${base}/v1/models`)).json();
const free = (j.data ?? []).filter((m) => m.id.endsWith(":free")).map((m) => m.id);
console.log("free models:", free.length);
console.log(free.join("\n"));
const model = process.argv[3];
if (model) {
  const r = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, messages: [{ role: "user", content: "say hi in 5 words, all lowercase" }], max_tokens: 30 }),
  });
  console.log("chat", model, r.status, (await r.text()).slice(0, 300));
}
