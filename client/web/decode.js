// Рабочий поток: распаковать пару картинок плитки (цвет, материал) в RGBA 264x264
let x;
const ready = fetch('decode.wasm').then((r) => r.arrayBuffer()).then((b) => WebAssembly.instantiate(b, {})).then((m) => { x = m.instance.exports; });
const SIZE = 264 * 264 * 4;
onmessage = async (e) => {
  const { n, pair } = e.data;
  try {
    await ready;
    const out = new Uint8Array(SIZE * 2);
    pair.forEach((b, i) => {
      const p = x.in_ptr(b.length);
      new Uint8Array(x.memory.buffer, p, b.length).set(b);
      const o = x.decode();
      if (!o) throw new Error('webp');
      out.set(new Uint8Array(x.memory.buffer, o, SIZE), i * SIZE);
    });
    postMessage({ n, out: out.buffer }, [out.buffer]);
  } catch (err) { postMessage({ n, out: null, err: String(err) }); }
};
