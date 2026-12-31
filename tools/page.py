#!/usr/bin/env python3
"""Шапка страницы для поисковиков и соцсетей: tools/page.py <index.html>. Запускается из build_web.sh после экспорта Godot."""
import hashlib, json, os, re, sys
URL = "https://maxims.top/wall/"
TITLE = "Стена Леннона: рисуй граффити онлайн | Lennon Wall"
NAME = "Стена Леннона"
SHORT = "Бери баллончик, кисть, валик или ведро краски и рисуй на пражской стене Леннона прямо в браузере. Одна стена на всех."
DESC = SHORT + " Трафареты, 24 цвета, отпечатки ладоней. Бесплатно и без регистрации, с телефона и компьютера."
EN = "Lennon Wall Prague online: grab a spray can, brush, roller or a bucket of paint and draw graffiti right in your browser on one wall shared by everyone. Free, no sign-up, phone and desktop."
LD = {"@context": "https://schema.org", "@type": "WebApplication", "name": NAME, "alternateName": ["Lennon Wall", "Lennonova zeď"], "url": URL, "image": URL + "cover.jpg",
      "description": DESC, "applicationCategory": "GameApplication", "operatingSystem": "Web", "browserRequirements": "WebGL 2", "inLanguage": ["ru", "en"],
      "isAccessibleForFree": True, "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"}}
HEAD = f'''<!-- page -->
<meta name="description" content="{DESC}">
<link rel="canonical" href="{URL}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Maxim's Games">
<meta property="og:title" content="{NAME}">
<meta property="og:description" content="{SHORT}">
<meta property="og:url" content="{URL}">
<meta property="og:image" content="{URL}cover.jpg">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Стена с граффити: портрет Леннона, красное сердце, надписи на разных языках">
<meta property="og:locale" content="ru_RU">
<meta property="og:locale:alternate" content="en_US">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{NAME}">
<meta name="twitter:description" content="{SHORT}">
<meta name="twitter:image" content="{URL}cover.jpg">
<meta name="theme-color" content="#4a2f1d">
<script type="application/ld+json">{json.dumps(LD, ensure_ascii=False)}</script>
<!-- /page -->'''
p = sys.argv[1]; s = open(p, encoding="utf-8").read()
s = re.sub(r"<!-- page -->.*?<!-- /page -->\n?", "", s, flags=re.S)
s = re.sub(r'<meta name="robots"[^>]*>|<meta name="description"[^>]*>', "", s)
s = re.sub(r"<html lang=\"\w+\">", '<html lang="ru">', s)
s, n = re.subn(r"<title>.*?</title>", f"<title>{TITLE}</title>\n{HEAD}", s, count=1, flags=re.S)
# Логотип Godot из заставки: соцсети брали его как картинку страницы
s = re.sub(r'(<img id="status-splash"[^>]*?) src="[^"]*"', r'\1 src="data:,"', s)
s, k = re.subn(r"(<canvas id=\"canvas\"[^>]*>).*?(</canvas>)", lambda m: f"{m[1]}<h1>{NAME}</h1><p>{DESC}</p><p lang=\"en\">{EN}</p>{m[2]}", s, count=1, flags=re.S)
# Занавес и загрузчик стены: client/web/load.js
BASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../build/base/")
tag = " ".join(f'data-{q}="{hashlib.sha256(open(f"{BASE}pack_{q}.bin", "rb").read()).hexdigest()[:12]}"' for q in ("far", "1", "0"))
CURTAIN = f'''<!-- curtain --><style>
#curtain {{ position: fixed; inset: 0; z-index: 10; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; padding: 24px; color: #fff6e6; font: 600 17px/1.4 system-ui, sans-serif; text-align: center; transition: opacity .35s; text-shadow: 0 1px 3px #0008;
  background: repeating-linear-gradient(90deg, #0004 0 2px, #0000 2px 25vmax), repeating-linear-gradient(0deg, #0004 0 2px, #0000 2px 12.5vmax), radial-gradient(120% 90% at 20% 0, #8d8982, #55504a 80%); }}
#curtain svg {{ width: 104px; height: 150px; filter: drop-shadow(0 6px 10px #0006); animation: shake 1.6s ease-in-out infinite; transform-origin: 50% 80%; }}
@keyframes shake {{ 0%, 55%, 100% {{ transform: rotate(0); }} 62%, 78%, 94% {{ transform: rotate(-9deg) translateY(-5px); }} 70%, 86% {{ transform: rotate(9deg) translateY(4px); }} }}
@media (prefers-reduced-motion: reduce) {{ #curtain svg {{ animation: none; }} }}
#curtain b {{ font-size: clamp(30px, 8vw, 48px); line-height: 1.1; font-weight: 800; }}
#curtain-line {{ width: min(300px, 70vw); height: 12px; border-radius: 6px; background: #0007; padding: 3px; box-sizing: border-box; overflow: hidden; }}
#curtain-bar {{ width: 100%; height: 100%; border-radius: 3px; background: #d8232f; transform: scaleX(0); transform-origin: left; }}
#status-progress {{ opacity: 0; }}
</style><div id="curtain" role="status"><svg viewBox="0 0 70 100" aria-hidden="true"><rect x="28" y="2" width="14" height="9" rx="2" fill="#d8232f"/><rect x="26" y="11" width="18" height="8" fill="#ece7da"/><path d="M13 32q0-9 13-13h18q13 4 13 13z" fill="#aeb4bb"/><rect x="12" y="32" width="46" height="64" rx="4" fill="#c9ced3"/><rect x="12" y="37" width="46" height="46" fill="#d8232f"/><path d="M35 76C21 66 19 61 19 55a8 8 0 0 1 16-3a8 8 0 0 1 16 3c0 6-2 11-16 21z" fill="#fff6e6"/><rect x="17" y="32" width="6" height="64" fill="#fff" opacity=".35"/><rect x="50" y="32" width="8" height="64" fill="#000" opacity=".18"/></svg><b id="curtain-name">{NAME}</b><div id="curtain-line"><div id="curtain-bar"></div></div><span id="curtain-text"></span></div>
<!-- /curtain -->'''
s = re.sub(r"<!-- curtain -->.*?<!-- /curtain -->\n?|<script src=\"(?:load|sound).js\"[^>]*></script>\n?", "", s, flags=re.S)
s, c1 = re.subn(r'(?=<div id="status">)', lambda m: CURTAIN + "\n", s, count=1)
s, c2 = re.subn(r'(?=<script src="index.js">)', lambda m: f'<script src="load.js" {tag}></script><script src="sound.js" defer></script>\n', s, count=1)
k = k and c1 and c2
assert n == 1 and k == 1, "index.html изменился, проверьте tools/page.py"
open(p, "w", encoding="utf-8").write(s)
