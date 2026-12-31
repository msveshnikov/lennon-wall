#!/bin/bash
# Нулевой снимок стены для сервера: build/zero/{x}_{y}.z. Переделать после смены начального рисунка (cut_tiles.py)
set -euo pipefail
cd "$(dirname "$0")/.."
${P:-python3} tools/make_zero.py
node -e "
const fs=require('fs'),z=require('zlib'),d='build/zero/';let n=0,s=0;
for(const f of fs.readdirSync(d)){const b=z.zstdCompressSync(fs.readFileSync(d+f),{params:{[z.constants.ZSTD_c_compressionLevel]:9}});fs.writeFileSync(d+f.replace('.raw','.z'),b);fs.unlinkSync(d+f);n++;s+=b.length}
console.log('плиток',n,'МБ',(s/1e6).toFixed(1))"
