"""Значки кнопок b_<имя>.svg, 48x48. Предметы ящика делает assets/blender."""
import sys
O=sys.argv[1]
J={
'menu':'<path d="M9,14h30M9,24h30M9,34h30" stroke="#fff6e6" stroke-width="5" stroke-linecap="round"/>',
'sound':'<path d="M7,18h8l11,-9v30l-11,-9h-8z" fill="#fff6e6"/><path d="M32,17q5,7 0,14M37,11q10,13 0,26" fill="none" stroke="#fff6e6" stroke-width="4" stroke-linecap="round"/>',
'mute':'<path d="M7,18h8l11,-9v30l-11,-9h-8z" fill="#fff6e6"/><path d="M32,18l11,12M43,18l-11,12" stroke="#fff6e6" stroke-width="4.5" stroke-linecap="round"/>',
'hand':'<path d="M15,27V13a3,3 0 0 1 6,0v9V9a3,3 0 0 1 6,0v13V11a3,3 0 0 1 6,0v13V16a3,3 0 0 1 6,0v15c0,8 -5,12 -12,12c-7,0 -9,-3 -12,-8l-6,-9c-2,-4 3,-6 5,-3z" fill="#fff6e6"/>',
'pipette':'<path d="M28,8c4,-5 13,3 8,8l-5,5l2,2l-3,3l-12,-12l3,-3l2,2z" fill="#fff6e6"/><path d="M26,21L12,35l-2,5l5,-2l14,-14" fill="none" stroke="#fff6e6" stroke-width="3.400" stroke-linejoin="round"/>',
'history':'<path d="M9,15a17,17 0 1 1 -2,9" fill="none" stroke="#fff6e6" stroke-width="4.500" stroke-linecap="round"/><path d="M8,6v10h10" fill="none" stroke="#fff6e6" stroke-width="4.500" stroke-linecap="round" stroke-linejoin="round"/><path d="M24,15v10l7,4" fill="none" stroke="#fff6e6" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
'undo':'<path d="M17,9L7,19l10,10" fill="none" stroke="#fff6e6" stroke-width="4.500" stroke-linecap="round" stroke-linejoin="round"/><path d="M9,19h18a10,10 0 0 1 0,20h-9" fill="none" stroke="#fff6e6" stroke-width="4.500" stroke-linecap="round"/>',
'eye':'<path d="M4,24q20,-26 40,0q-20,26 -40,0z" fill="none" stroke="#fff6e6" stroke-width="4" stroke-linejoin="round"/><circle cx="24" cy="24" r="6.500" fill="#fff6e6"/>',
'flag':'<path d="M12,6v37" stroke="#fff6e6" stroke-width="4.500" stroke-linecap="round"/><path d="M14,8q8,-4 14,0t12,1l-5,9l5,9q-6,3 -12,-1t-14,1z" fill="#ff6b5e"/>',
}
for k,a in J.items(): open(f'{O}/b_{k}.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="96" height="96">{a}</svg>')
