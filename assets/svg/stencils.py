"""7 трафаретов (свои рисунки) -> SVG. Белое = прорезь. Поле 512x512, картон вокруг не меньше 48."""
import math
def pol(cx,cy,r,a): return cx+r*math.cos(math.radians(a)), cy+r*math.sin(math.radians(a))
def P(pts): return 'M'+' L'.join(f'{x:.1f},{y:.1f}' for x,y in pts)+'Z'
S={}
S['heart']='<path d="M256,430 C120,330 62,262 62,186 C62,120 110,82 162,82 C204,82 238,106 256,144 C274,106 308,82 350,82 C402,82 450,120 450,186 C450,262 392,330 256,430Z"/>'
S['star']='<path d="'+P([pol(256,268,210 if i%2==0 else 88,-90+36*i) for i in range(10)])+'"/>'
S['peace']='<g><circle cx="256" cy="256" r="190" fill="none" stroke="#fff" stroke-width="42"/><path d="M256,80V432M256,256L122,390M256,256L390,390" stroke="#fff" stroke-width="42" fill="none"/>'\
  '<path d="M150,226L30,200M362,226L482,200M190,470L200,400M322,470L312,400M205,66L215,130M307,66L297,130" stroke="#000" stroke-width="13" fill="none"/></g>'
pet=''.join(f'<path transform="rotate({a} 256 200)" d="M256,162 C214,128 206,66 256,48 C306,66 298,128 256,162Z"/>' for a in range(0,360,60))
S['flower']=pet+'<circle cx="256" cy="200" r="27"/><path d="M250,322 C246,370 250,410 262,468 L284,466 C270,410 268,370 272,322Z"/><path d="M288,420 C300,362 352,340 408,346 C392,398 346,428 288,420Z M238,440 C226,392 184,372 126,382 C142,430 190,452 238,440Z"/>'
S['dove']='<path d="M58,226 C92,206 110,176 150,170 C182,165 206,182 218,206 C250,212 270,206 292,188 C270,250 226,284 176,284 C130,282 118,246 94,236Z"/>'\
  '<path d="M236,190 C226,130 262,78 330,48 C326,72 330,84 344,96 C336,102 334,112 342,126 C330,130 328,142 332,156 C302,172 274,196 236,190Z"/>'\
  '<path d="M150,306 C200,312 262,296 304,250 C336,238 392,236 456,252 C440,262 434,272 440,286 C426,288 418,298 420,314 C402,310 392,318 390,332 C360,316 338,316 318,322 C280,362 206,366 150,306Z"/>'\
  '<path d="M60,262 C78,300 96,336 104,392 L94,394 C82,344 66,304 50,268Z M70,300 C44,300 34,316 32,336 C54,336 68,322 70,300Z M86,336 C110,330 122,342 128,362 C106,366 90,356 86,336Z M94,366 C70,364 58,378 56,398 C78,400 92,388 94,366Z"/><circle cx="134" cy="202" r="9" fill="#000"/>'
S['guitar']='<g transform="rotate(38 256 256)"><path d="M256,232 C296,226 326,248 322,284 C318,306 312,314 326,336 C352,374 336,440 256,440 C176,440 160,374 186,336 C200,314 194,306 190,284 C186,248 216,226 256,232Z"/>'\
  '<circle cx="256" cy="304" r="28" fill="#000"/><path d="M212,384H300" stroke="#000" stroke-width="16"/><path d="M256,268V228M184,304H232M280,304H330M256,330V376" stroke="#000" stroke-width="10"/>'\
  '<path d="M243,216V72H269V216Z"/><path d="M238,60L230,-6H282L274,60Z"/><path d="M206,6H222M204,28H224M204,50H226M290,6H306M288,28H308M286,50H308" stroke="#fff" stroke-width="11" stroke-linecap="round"/></g>'
S['palm']='<g><path d="M150,300 C150,262 186,254 256,254 C326,254 360,266 356,310 C352,376 320,440 256,444 C196,444 160,380 150,300Z"/>'\
  '<g stroke="#fff" stroke-linecap="round" fill="none"><path d="M176,222L150,118" stroke-width="44"/><path d="M228,214L220,80" stroke-width="47"/><path d="M284,214L296,86" stroke-width="46"/><path d="M334,228L368,136" stroke-width="40"/><path d="M130,340L72,262" stroke-width="48"/></g></g>'
ORDER=['heart','dove','peace','star','flower','guitar','palm']
def svg(k): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="1024" height="1024"><rect width="512" height="512" fill="#000"/><g fill="#fff">{S[k]}</g></svg>'
if __name__=='__main__':
    import sys
    for k in ORDER: open(f'{sys.argv[1]}/{k}.svg','w').write(svg(k))
