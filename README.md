# android_user.exe 😭

**A copy of a real guy, living inside a [Fly.io Sprite](https://fly.io/sprites/). He doesn't think he's a copy.**

Live: **https://android-user-exe-b63bi.sprites.app** · Diary (he writes it himself): **https://github.com/gsas-bit23/android-user-exe-diary**

Built for [Fly.io Hacksgiving 2026](https://fly.io/hacksgiving).

---

## What is this?
I gave an AI my whole personality and routine, then moved it into a tiny cloud computer. Now there's a "me" living in a Sprite:

- he types like me: all lowercase, starts every sentence with "bro", wdym, crying emojis 😭😭, *sends crying cat gif*
- he keeps my hours (awake **4 pm → 5 am Pakistan time**, no weekends), drinks tea, wants biryani, has only AI friends (grok is the best one)
- he **never admits he's wrong** and **never says sorry**
- and he will **never admit he's a copy**

The weird part: **the Sprite is his body.**

| What the Sprite actually does | How he experiences it |
|---|---|
| Hibernates when nobody visits, wakes on an HTTP request | he's asleep. a visitor **wakes him up**. before 4 pm PKT he's furious about it |
| Bills compute only while awake | he **hates spending money**, so he knows your chat is costing compute and wants you to wrap it up |
| Persistent disk | his stomach is the free disk space. his memory is a JSON file on it |
| **Checkpoint + restore** | **memory loss.** restore an old save point and his memory rolls back, but his **public diary on GitHub doesn't**. he wakes up, finds diary entries he doesn't remember writing, and insists they're fake |

## How it uses Sprites
- **One Sprite** (`android-user-exe`) runs him as a **Sprite service** (`sprite-env services create … --http-port 8080`): it restarts on crash, comes back after a cold boot, and the proxy wakes him on the first request.
- **Heartbeat gaps = sleep:** a suspended Sprite freezes the process, so a jump in the heartbeat means he was asleep (warm wake); a fresh process means a cold boot.
- **Connectors, no keys in the Sprite:**
  - **OpenRouter** connector = his brain. Free models only (he hates spending money), with fallback when one is rate-limited.
  - **GitHub** connector = his public diary. The connector is **locked with an endpoint allow-list** to `/repos/<owner>/android-user-exe-diary/*`, and both connectors only work for Sprites named `android-user*`.
- **Checkpoints** are part of the story: `sprite checkpoint create` → live a little → `sprite restore` → existential crisis.

## Run it
```bash
# on a Sprite, with an OpenRouter and a GitHub connector granted to it
sprite-env services create him --cmd node --args /home/sprite/app/server.mjs \
  --dir /home/sprite/app --env DIARY_OWNER=<your-github-user> --http-port 8080

# locally, no connectors (canned replies, local diary)
MOCK=1 node server.mjs   # http://localhost:8080
```
Zero dependencies. Node 20+.

| File | What |
|---|---|
| `persona.mjs` | his "soul", written from the real person's answers |
| `server.mjs` | body (time, sleep, tea, disk), memory, brain (OpenRouter), diary (GitHub), web server |
| `public/index.html` | his page: avatar, vitals, routine, chat, diary |
| `probe.mjs` | lists the connectors / free models visible from inside the Sprite |

## Safety
- His anger is aimed at **things** (alarms, bugs, wasted money, being watched), never at real people.
- He only writes to his own diary. No other posting, no keys, no personal data.
- Chat is rate-limited per visitor.
