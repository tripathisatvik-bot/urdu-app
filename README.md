# Ravaan (رواں) — Urdu Nastaliq reading and speaking app

## Put it online (free, needed for install and microphone on a phone)
1. Unzip. Create a repository on github.com and choose "uploading an existing file".
2. Drag in everything INSIDE the urdu-app folder (keep the api and icons folders) and commit.
3. On vercel.com, sign in with GitHub, choose Add New > Project, pick the repository, press Deploy.
4. Open the https address it gives you on your phone and press Install.
   (iPhone: Safari > Share > Add to Home Screen.)

## Try it on your computer
With Node.js 18 or newer: `node server.js`, then open http://localhost:3000

## Check after deploying
- ↻ shows which sources failed to load, if any. Feed addresses are at the top of api/feed.js.
- Tap a word, press Listen, and try Start speaking (Chrome, Edge or Safari).

## Limits
- "Daily" refresh happens when the app is opened (or while it stays open), not while it is closed.
- Listening uses an Urdu voice on your device. Without one it uses an unofficial Google Translate
  voice (api/tts.js), which may stop working. For a public or paid app, replace it with a licensed
  text-to-speech service.
- News shows only the publisher's headline and summary, with a link. BBC asks for permission for
  business use of its feeds; check each publisher's terms before making money from the app.
- Offline: the app and the last fetched articles open; meanings, news and refresh need internet.

## After editing files
Change `ravaan-v1` in sw.js to `ravaan-v2` so installed copies drop old cached files.
