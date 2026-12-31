"""Начальный рисунок одним файлом на уровень: build/base/pack_{far,1,0}.bin. Формат описан в client/web/load.js"""
import json, os, struct
B = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../build/base/")
lods = json.load(open(B + "manifest.json"))["lods"]
for name, levels in (("far", range(len(lods) - 1, 1, -1)), ("1", [1]), ("0", [0])):
    head, body, n = b"", b"", 0
    for l in levels:
        for x, y in lods[l]["have"]:
            c, m = (open(f"{B}{l}/{x}_{y}_{q}.webp", "rb").read() for q in "cm")
            head += struct.pack("<BBBBII", l, x, y, 0, len(c), len(m)); body += c + m; n += 1
    d = struct.pack("<I", n) + head + body
    if not os.path.exists(f := f"{B}pack_{name}.bin") or open(f, "rb").read() != d: open(f, "wb").write(d)
    print("pack", name, n, "плиток", len(d) // 1000, "КБ")
