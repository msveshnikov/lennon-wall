// Голос, музыка и проверка ролика через Gemini. Ключи: . tools/promo/keys.sh
//   node gemini.mjs voice [имя...]        -> build/promo/src/v-<имя>.wav
//   node gemini.mjs music <модель> <имя>  -> build/promo/src/<имя>
//   node gemini.mjs ask "<вопрос>" файлы...
import { writeFileSync, readFileSync } from 'fs';
const SRC = new URL('../../build/promo/src/', import.meta.url), { GEMINI_KEY: F, GEMINI_KEY_PAID: P } = process.env;
const call = async (model, body, keys = [F, F, P, P], ms = 240000) => {
  for (const key of keys.filter(Boolean)) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) }).catch((e) => ({ status: e.message, json: async () => ({}) }));
    const d = await r.json(), p = d.candidates?.[0]?.content?.parts;
    if (p?.length) return { p, paid: key === P };
    console.error(model, r.status, JSON.stringify(d.error?.message || d).slice(0, 250)); await new Promise((s) => setTimeout(s, 1500));
  } return null; };
const WHO = 'an old concrete wall that has come to life, a lovable cartoon character: very deep, gravelly, rumbling, slow-witted but warm, dry comic timing';
export const LINES = {
  1: ['deadpan, bored', "Hi. I'm a wall."],
  2: ['weary, dry, matter-of-fact', "I've got one job. Keep people apart."],
  3: ['a heavy sigh first, then sad and small', "It's... a lonely job."],
  4: ['suddenly alert and suspicious, whispering', "Wait. What's that?"],
  5: ['startled, then helplessly giggling because it is being tickled', 'Hey! Hey-hey-hey! Ohoho... that tickles!'],
  6: ['delighted, amazed, getting louder and faster', 'Then another stranger came! And another! And another!'],
  7: ['ecstatic, shouting with joy, laughing', 'Pink! Gold! A whole bucket of blue!'],
  8: ['awed, proud, big and warm', 'Now the whole world paints me. Same wall. Same time.'],
  9: ['friendly, showing a magic trick', 'You draw it there... it shows up here. Live.'],
  10: ['cheerful, brisk, punchy', 'No app. No sign-up. Just grab a can.'],
  11: ['warm, chuckling at himself', "Keep people apart? Heh. I'm terrible at it now."],
  12: ['tender, inviting', 'Come on. I saved you a spot.'],
  13: ['whispering, playful, a little worried', 'Just... not on the eyes.'] };
const [cmd, ...a] = process.argv.slice(2);
if (cmd === 'voice') for (const [n, [mood, text]] of Object.entries(LINES)) {
  if (a.length && !a.includes(n)) continue;
  const r = await call('gemini-3.8-flash-tts', { contents: [{ role: 'user', parts: [{ text, speech_metadata: { style: `${WHO}; ${mood}` } }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice: process.env.VOICE || 'Algenib' } } } }, undefined, 60000);
  const d = r?.p.find((p) => p.inlineData)?.inlineData; if (d) writeFileSync(new URL(`v-${process.env.TAG || ''}${n}.wav`, SRC), Buffer.from(d.data, 'base64')); console.log(n, d ? 'ok' : 'НЕТ', r?.paid ? 'платный' : ''); }
if (cmd === 'music') { const r = await call(a[0], { contents: [{ role: 'user', parts: [{ text: process.env.PROMPT }] }], generationConfig: { responseModalities: ['AUDIO'] } }, [F, P]); const d = r?.p.find((p) => p.inlineData)?.inlineData;
  if (d) writeFileSync(new URL(a[1], SRC), Buffer.from(d.data, 'base64')); console.log(a[1], d ? 'ok ' + d.mimeType : 'НЕТ', r?.paid ? 'платный' : ''); }
if (cmd === 'ask') { const [q, ...files] = a, mime = { mp4: 'video/mp4', wav: 'audio/wav', mp3: 'audio/mpeg', png: 'image/png', jpg: 'image/jpeg' };
  const r = await call(process.env.MODEL || 'gemini-3.8-flash', { contents: [{ role: 'user', parts: [{ text: q }, ...files.flatMap((f) => [{ text: f }, { inlineData: { mimeType: mime[f.split('.').pop()], data: readFileSync(f).toString('base64') } }])] }], generationConfig: { thinkingConfig: { thinkingLevel: 'LOW' } } });
  console.log(r?.p.filter((p) => !p.thought).map((p) => p.text).join('') || 'нет ответа'); }
