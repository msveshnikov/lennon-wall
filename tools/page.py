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
#curtain {{ position: fixed; inset: 0; z-index: 10; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; padding: 24px; background: #9c9994; color: #1f1a16; font: 17px/1.4 system-ui, sans-serif; text-align: center; transition: opacity .35s; }}
#curtain b {{ font-size: clamp(28px, 7vw, 44px); line-height: 1.1; }}
#curtain-line {{ width: min(300px, 70vw); height: 6px; border-radius: 3px; background: #0003; overflow: hidden; }}
#curtain-bar {{ width: 100%; height: 100%; background: #b3202a; transform: scaleX(0); transform-origin: left; }}
#status-progress {{ opacity: 0; }}
</style><div id="curtain" role="status"><b id="curtain-name">{NAME}</b><div id="curtain-line"><div id="curtain-bar"></div></div><span id="curtain-text"></span></div>
<!-- /curtain -->'''
s = re.sub(r"<!-- curtain -->.*?<!-- /curtain -->\n?|<script src=\"(?:load|sound).js\"[^>]*></script>\n?", "", s, flags=re.S)
s, c1 = re.subn(r'(?=<div id="status">)', lambda m: CURTAIN + "\n", s, count=1)
s, c2 = re.subn(r'(?=<script src="index.js">)', lambda m: f'<script src="load.js" {tag}></script><script src="sound.js" defer></script>\n', s, count=1)
k = k and c1 and c2
assert n == 1 and k == 1, "index.html изменился, проверьте tools/page.py"
open(p, "w", encoding="utf-8").write(s)
