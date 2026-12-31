"""Предметы для ящика: <имя>.svg и слой краски <имя>_c.svg (белый, красится в игре). Поле 64x84."""
import sys
O=sys.argv[1]
G='<linearGradient id="m" x1="0" x2="1"><stop offset="0" stop-color="#8d9196"/><stop offset=".3" stop-color="#f4f6f7"/><stop offset=".6" stop-color="#b9bec3"/><stop offset="1" stop-color="#6d7277"/></linearGradient>'\
  '<linearGradient id="w" x1="0" x2="1"><stop offset="0" stop-color="#a8763f"/><stop offset=".4" stop-color="#dba766"/><stop offset="1" stop-color="#8a5c2e"/></linearGradient>'\
  '<linearGradient id="k" x1="0" x2="1"><stop offset="0" stop-color="#2a2c30"/><stop offset=".35" stop-color="#6a6e75"/><stop offset="1" stop-color="#17181a"/></linearGradient>'\
  '<linearGradient id="s" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset=".35" stop-color="#fff" stop-opacity=".45"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></linearGradient>'
# имя: (низ, краска, верх поверх краски)
I={
'spray':('<path d="M17,30h30v46q0,4 -4,4H21q-4,0 -4,-4z" fill="url(#m)"/><path d="M19,30q0,-9 8,-11h10q8,2 8,11z" fill="url(#m)"/><rect x="28" y="11" width="8" height="8" rx="1.5" fill="#f3f3f0"/><circle cx="29.5" cy="14.5" r="1.4" fill="#333"/>',
  '<path d="M17,38h30v28H17z"/><path d="M27,4h10q2,0 2,2v6H25V6q0,-2 2,-2z"/>','<path d="M17,38h30v28H17z" fill="url(#s)"/><path d="M25,4h14v8H25z" fill="url(#s)"/><path d="M22,58q5,-12 10,-3t10,-5" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round" opacity=".85"/>'),
'marker':('<path d="M24,30h16v44q0,6 -8,6t-8,-6z" fill="#f2f0ea"/><path d="M24,30h16v44q0,6 -8,6t-8,-6z" fill="url(#s)" opacity=".7"/><path d="M26,30l2,-9h8l2,9z" fill="url(#k)"/>',
  '<path d="M29,21v-6l6,-7v13z"/><path d="M24,44h16v18H24z"/>','<path d="M24,44h16v18H24z" fill="url(#s)" opacity=".7"/>'),
'chalk':('<g transform="rotate(16 32 46)"/>','<path d="M26,16l12,4l-3,56q-6,3 -12,0z"/><path d="M46,48l9,4l-6,27q-5,1 -9,-2z" opacity=".75"/>','<path d="M26,16l12,4l-3,56q-6,3 -12,0z" fill="url(#s)" opacity=".55"/><path d="M26,16l12,4l-1,3q-7,1 -11,-3z" fill="#fff" opacity=".5"/>'),
'brush':('<path d="M29,34h8l2,14v26q0,7 -6,7t-6,-7V48z" fill="url(#w)"/><circle cx="33" cy="74" r="2" fill="#5b3a1b"/><path d="M24,24h18v13H24z" fill="url(#m)"/><path d="M24,28h18M24,33h18" stroke="#666" stroke-width="1"/>',
  '<path d="M24,24q-3,-9 2,-19q3,4 7,-1q4,5 6,1q6,10 3,19z"/>','<path d="M28,23q-1,-8 1,-13M33,23V9M38,23q1,-8 0,-13" stroke="#000" stroke-width="1.2" opacity=".35" fill="none"/>'),
'roller':('<path d="M52,16h6v16H33v16" stroke="url(#k)" stroke-width="4" fill="none" stroke-linejoin="round"/><path d="M29,46h8l1,28q0,6 -5,6t-5,-6z" fill="#c8452f"/><path d="M29,46h8l1,28q0,6 -5,6t-5,-6z" fill="url(#s)" opacity=".7"/>',
  '<rect x="6" y="6" width="46" height="20" rx="6"/>','<rect x="6" y="6" width="46" height="20" rx="6" fill="#000" opacity=".12"/><path d="M10,10h38" stroke="#fff" stroke-width="3" opacity=".45" stroke-linecap="round"/><path d="M12,21h2M20,18h2M27,22h2M36,19h2M43,22h2M16,15h2M31,14h2" stroke="#000" stroke-width="2" opacity=".2"/>'),
'pole':('<path d="M54,12h5v12H34v8" stroke="url(#k)" stroke-width="3" fill="none" stroke-linejoin="round"/><path d="M31.500,30h5v52h-5z" fill="url(#w)"/><path d="M30.500,30h7v7h-7z" fill="url(#m)"/>',
  '<rect x="3" y="4" width="52" height="15" rx="5"/>','<rect x="3" y="4" width="52" height="15" rx="5" fill="#000" opacity=".12"/><path d="M7,7.500h44" stroke="#fff" stroke-width="2.400" opacity=".45" stroke-linecap="round"/>'),
'bucket':('<path d="M9,32q23,-34 46,0" stroke="#777c82" stroke-width="2.600" fill="none"/><path d="M8,30h48l-6,46q-18,8 -36,0z" fill="url(#m)"/><ellipse cx="32" cy="30" rx="24" ry="8" fill="#5e6368"/>',
  '<ellipse cx="32" cy="31.500" rx="21" ry="6"/><path d="M12,36q3,2 5,2v14q0,4 3,4t3,-4V39q4,1 7,1v22q0,4 3.500,4t3.500,-4V40q9,-1 15,-4l-1,-6H11z"/>','<ellipse cx="30" cy="30" rx="13" ry="2.500" fill="#fff" opacity=".35"/>'),
'palm':('<path d="M13,38h38v38q0,4 -4,4H17q-4,0 -4,-4z" fill="#e9e4d6"/><path d="M13,38h38v38q0,4 -4,4H17q-4,0 -4,-4z" fill="url(#s)" opacity=".55"/><ellipse cx="32" cy="38" rx="19" ry="6" fill="#b9b3a2"/>',
  '<ellipse cx="32" cy="39" rx="16" ry="4.300"/><g transform="translate(32 60) scale(.78)"><path d="M-9,2q9,-6 18,0q2,14 -9,15q-11,-1 -9,-15z"/><path d="M-8,-2L-11,-12M-2.500,-4V-16M3.500,-4L5,-15M8.500,-1L13,-9M-10,7L-17,0" stroke="#fff" stroke-width="5" stroke-linecap="round"/></g><path d="M20,12q4,-6 7,0v18h-7zM30,8q4,-5 7,0v22h-7zM40,14q4,-5 6,1l-2,16h-6z" opacity="0"/>',''),
}
J={ # кнопки, белые линии 48x48
'stencil':'<path d="M6,12l30,-5l6,31l-30,5z" fill="#c99b63"/><path d="M8,8h32v32H8z" fill="#e0b57e"/><path d="M24,34C14,27 12,23 12,19a6,6 0 0 1 12,-2a6,6 0 0 1 12,2c0,4 -2,8 -12,15z" fill="#3a2a1e"/>',
'hand':'<path d="M15,27V13a3,3 0 0 1 6,0v9V9a3,3 0 0 1 6,0v13V11a3,3 0 0 1 6,0v13V16a3,3 0 0 1 6,0v15c0,8 -5,12 -12,12c-7,0 -9,-3 -12,-8l-6,-9c-2,-4 3,-6 5,-3z" fill="#fff6e6"/>',
'pipette':'<path d="M28,8c4,-5 13,3 8,8l-5,5l2,2l-3,3l-12,-12l3,-3l2,2z" fill="#fff6e6"/><path d="M26,21L12,35l-2,5l5,-2l14,-14" fill="none" stroke="#fff6e6" stroke-width="3.400" stroke-linejoin="round"/>',
'undo':'<path d="M17,9L7,19l10,10" fill="none" stroke="#fff6e6" stroke-width="4.500" stroke-linecap="round" stroke-linejoin="round"/><path d="M9,19h18a10,10 0 0 1 0,20h-9" fill="none" stroke="#fff6e6" stroke-width="4.500" stroke-linecap="round"/>',
'eye':'<path d="M4,24q20,-26 40,0q-20,26 -40,0z" fill="none" stroke="#fff6e6" stroke-width="4" stroke-linejoin="round"/><circle cx="24" cy="24" r="6.500" fill="#fff6e6"/>',
'flag':'<path d="M12,6v37" stroke="#fff6e6" stroke-width="4.500" stroke-linecap="round"/><path d="M14,8q8,-4 14,0t12,1l-5,9l5,9q-6,3 -12,-1t-14,1z" fill="#ff6b5e"/>',
'mix':'<path d="M24,5a19,19 0 1 0 0,38c5,0 3,-5 2,-7c-1,-4 3,-5 6,-5c8,0 11,-4 11,-9c0,-10 -9,-17 -19,-17z" fill="#f1dcc0"/><circle cx="14" cy="21" r="3.600" fill="#d8232f"/><circle cx="21" cy="12.500" r="3.600" fill="#f2c51d"/><circle cx="31" cy="13" r="3.600" fill="#2fae4a"/><circle cx="37" cy="21" r="3.600" fill="#1b4fae"/>',
'pin':'<path d="M10,25l9,9L39,13" fill="none" stroke="#fff6e6" stroke-width="5.500" stroke-linecap="round" stroke-linejoin="round"/>',
'cross':'<path d="M13,13l22,22M35,13L13,35" stroke="#fff6e6" stroke-width="5.500" stroke-linecap="round"/>',
'move':'<path d="M24,5v38M5,24h38M18,11l6,-6l6,6M18,37l6,6l6,-6M11,18l-6,6l6,6M37,18l6,6l-6,6" fill="none" stroke="#fff6e6" stroke-width="3.600" stroke-linecap="round" stroke-linejoin="round"/>',
}
for k,(a,c,b) in I.items():
    h='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 84" width="128" height="168">'
    open(f'{O}/{k}.svg','w').write(f'{h}<defs>{G}</defs>{a}</svg>'); open(f'{O}/{k}_c.svg','w').write(f'{h}<g fill="#fff">{c}</g></svg>'); open(f'{O}/{k}_t.svg','w').write(f'{h}<defs>{G}</defs>{b}</svg>')
for k,a in J.items(): open(f'{O}/b_{k}.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="96" height="96">{a}</svg>')
