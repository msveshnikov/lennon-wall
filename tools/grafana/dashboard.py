"""Дашборд Grafana «Стена Леннона»: python3 tools/grafana/dashboard.py. Числа даёт служба wall-metrics (server/metrics.js) через Prometheus, ленту и события Loki."""
import json, os, urllib.request, urllib.error
URL = 'http://localhost:7000'
TOKEN = open(os.path.expanduser('~/.config/mcp-grafana/token')).read().strip()
PROM, LOKI = {'type': 'prometheus', 'uid': 'PBFA97CFB590B2093'}, {'type': 'loki', 'uid': 'P8E80F9AEF21F6940'}
BLUE, ORANGE, AQUA, YELLOW = '#338ced', '#e76624', '#00a888', '#d28e05'   # порядок проверен на различимость
GOOD, WARN, BAD = 'green', 'orange', 'red'
OS = {'iPhone': BLUE, 'Android': ORANGE, 'Компьютер': AQUA}
panels, y = [], 0

def steps(*s): return {'mode': 'absolute', 'steps': [{'color': c, 'value': v} for v, c in s]}
def prom(expr, legend='', instant=False, table=False, ref='A'):
    return {'refId': ref, 'datasource': PROM, 'expr': expr, 'legendFormat': legend, 'instant': instant, 'range': not instant, 'format': 'table' if table else 'time_series'}
def color(name, c): return {'matcher': {'id': 'byName', 'options': name}, 'properties': [{'id': 'color', 'value': {'mode': 'fixed', 'fixedColor': c}}]}
def col(name, **p):
    m = {'width': 'custom.width', 'unit': 'unit', 'hidden': 'custom.hideFrom.viz', 'links': 'links', 'cell': 'custom.cellOptions', 'decimals': 'decimals'}
    return {'matcher': {'id': 'byName', 'options': name}, 'properties': [{'id': m[k], 'value': v} for k, v in p.items()]}
def panel(kind, title, x, w, h, targets, ds=PROM, hint='', **k):
    p = {'id': len(panels) + 1, 'type': kind, 'title': title, 'description': hint, 'datasource': ds, 'gridPos': {'x': x, 'y': y, 'w': w, 'h': h}, 'targets': targets,
         'fieldConfig': {'defaults': k.pop('defaults', {}), 'overrides': k.pop('overrides', [])}, 'options': k.pop('options', {}), 'transformations': k.pop('tf', [])}
    p.update(k); panels.append(p)
def row(title):
    global y
    panels.append({'id': len(panels) + 1, 'type': 'row', 'title': title, 'collapsed': False, 'gridPos': {'x': 0, 'y': y, 'w': 24, 'h': 1}, 'panels': []}); y += 1
def stat(title, x, w, expr, th=None, unit='short', graph=False, hint='', dec=None, h=4, maps=None):
    d = {'unit': unit, 'thresholds': th or steps((None, 'text')), 'color': {'mode': 'thresholds'}, 'mappings': maps or [], 'noValue': '0'}
    if dec is not None: d['decimals'] = dec
    if graph: d['min'] = 0
    panel('stat', title, x, w, h, [prom(expr, instant=not graph)], hint=hint, defaults=d,
          options={'colorMode': 'value', 'graphMode': 'area' if graph else 'none', 'reduceOptions': {'calcs': ['lastNotNull'], 'values': False, 'fields': ''}, 'textMode': 'value', 'justifyMode': 'center'})
def lines(title, x, w, h, targets, unit='short', colors=None, hint='', fill=10, stack=False, dec=None, limit=None):
    d = {'unit': unit, 'min': 0, 'color': {'mode': 'palette-classic'}, 'custom': {'drawStyle': 'line', 'lineWidth': 2, 'fillOpacity': fill, 'showPoints': 'never', 'spanNulls': 120000, 'lineInterpolation': 'stepAfter' if unit == 'people' else 'linear',
         'stacking': {'mode': 'normal' if stack else 'none', 'group': 'A'}, 'axisSoftMax': 5 if unit == 'people' else None, 'thresholdsStyle': {'mode': 'line' if limit else 'off'}}}
    if unit == 'people': d['unit'] = 'short'; d['decimals'] = 0
    if dec is not None: d['decimals'] = dec
    if limit: d['thresholds'] = steps((None, 'transparent'), (limit, 'red'))
    panel('timeseries', title, x, w, h, targets, hint=hint, defaults=d, overrides=[color(n, c) for n, c in (colors or {}).items()],
          options={'legend': {'displayMode': 'list', 'placement': 'bottom', 'showLegend': len(targets) > 1 or '{{' in targets[0]['legendFormat']}, 'tooltip': {'mode': 'multi', 'sort': 'desc'}})
def bars(title, x, w, h, target, c=BLUE, hint='', ds=PROM, unit='locale', frame=False):
    panel('bargauge', title, x, w, h, [target], ds=ds, hint=hint, defaults={'unit': unit, 'min': 0, 'color': {'mode': 'fixed', 'fixedColor': c}},
          options={'orientation': 'horizontal', 'displayMode': 'basic', 'showUnfilled': False, 'valueMode': 'text', 'namePlacement': 'left', 'sizing': 'manual', 'minVizHeight': 18, 'text': {'titleSize': 12, 'valueSize': 14}, 'maxVizHeight': 24, 'reduceOptions': {'calcs': ['lastNotNull'], 'values': frame, 'fields': ''}},
          tf=[{'id': 'sortBy', 'options': {'sort': [{'field': 'Value #A', 'desc': True}]}}] if frame else [])
def order(names, sort=None, desc=True):
    t = [{'id': 'organize', 'options': {'excludeByName': {'Time': True}, 'indexByName': {k: i for i, k in enumerate(names)}, 'renameByName': names}}]
    return t + ([{'id': 'sortBy', 'options': {'sort': [{'field': sort, 'desc': desc}]}}] if sort else [])
TABLE = {'showHeader': True, 'cellHeight': 'sm', 'footer': {'show': False}}

# ---------- лента и события из Loki ----------
# После перезагрузки promtail перечитывает журнал заново с новым временем: строки, пришедшие с опозданием больше 2 минут, не берём
FRESH = '| label_format lag=`{{ sub (__timestamp__ | unixEpoch) (toDate "2006-01-02T15:04:05.999999Z07:00" .ts | unixEpoch) }}` | lag < 120'
def feed(kind): return ('{job="syslog"} |= " wall-feed[" |= `{"feed":"' + kind + '"` | regexp `^(?P<ts>\\S+) \\S+ wall-feed\\[\\d+\\]: (?P<msg>\\{.*\\})$` ' + FRESH + ' | line_format `{{.msg}}` | json')
def logs(expr, n=200): return {'refId': 'A', 'datasource': LOKI, 'expr': expr, 'queryType': 'range', 'maxLines': n}
LABELS = [{'id': 'extractFields', 'options': {'source': 'labels', 'format': 'json', 'replace': True, 'keepTime': True}}]
def pick(names): return LABELS + [{'id': 'filterFieldsByName', 'options': {'include': {'names': list(names)}}}, {'id': 'organize', 'options': {'indexByName': {k: i for i, k in enumerate(names)}, 'renameByName': names}}]

SAY = ('{{ if eq .ev "start" }}Сервер запущен{{ else if eq .ev "stop" }}Сервер остановлен{{ else if eq .ev "flag" }}Жалоба на рисунок {{.stroke}}{{ else if eq .ev "reject" }}Отключён посетитель: {{.why}}'
       '{{ else if eq .ev "admin" }}Модератор: {{ if eq .what "period" }}убрал рисунки за время{{ else if eq .what "hide" }}убрал рисунок{{ else if eq .what "ban" }}бан{{ else if eq .what "reject" }}отклонил жалобу{{ else }}{{.what}}{{ end }}'
       '{{ if and .user (ne .user "null") }}, художник №{{.user}}{{ end }}{{ if .strokes }}, мазков {{.strokes}}{{ end }}{{ else }}ОШИБКА {{.what}} {{.e}}{{ end }}')

# ========== сейчас ==========
people = steps((None, 'text'), (1, GOOD))
stat('Сейчас на стене', 0, 4, 'wall_online', people, graph=True, hint='Открытых страниц со стеной')
stat('Рисуют сейчас', 4, 4, 'wall_painting_now', people, graph=True, hint='Вели кистью за последние 20 секунд')
stat('Пришли сегодня', 8, 4, 'wall_day{what="Пришли"}')
stat('Рисовали сегодня', 12, 4, 'wall_day{what="Рисовали"}')
stat('Мазков сегодня', 16, 4, 'wall_day{what="Мазков"}', unit='locale')   # вместе с потёками от ведра, как на странице модератора
stat('Сервер', 20, 4, '(max(wall_up) * max(up{job="wall"})) or vector(0)', steps((None, BAD), (1, GOOD)), maps=[{'type': 'value', 'options': {'0': {'text': 'Не отвечает'}, '1': {'text': 'Работает'}}}])
y += 4
panel('text', 'Стена сейчас', 0, 16, 9, [], hint='Снимок обновляется раз в минуту', options={'mode': 'html', 'content':
      '<a href="https://maxims.top/wall/" target="_blank" title="Открыть стену"><img src="https://maxims.top/wall/now.webp?${__to}" width="100%" alt="Вся стена"></a>'})
who = {'who': 'Кто', 'from': 'Откуда', 'os': 'Устройство', 'tool': 'Чем', 'colors': 'Цвета', 'where': 'Где', 'Value': 'Мазков'}
panel('table', 'Кто на стене', 16, 8, 6, [prom('sum by (from, os) (wall_online_from)', instant=True, table=True)], defaults={'noValue': 'Никого'},
      hint='Из какой страны и с чего. Открытая страница считается, даже если человек просто смотрит', options=TABLE, tf=order({'from': 'Откуда', 'os': 'Устройство', 'Value': 'Человек'}, 'Человек'), overrides=[col('Человек', width=80)])
y += 6
stat('Пик за сегодня', 16, 4, 'wall_day{what="Пик"}', h=3)
stat('Всего людей', 20, 4, 'wall_people_total', h=3, unit='locale')
y += 3
panel('table', 'Рисуют прямо сейчас', 0, 24, 5, [prom('sum by (who, from, os, tool, colors, where) (wall_painting)', instant=True, table=True)], defaults={'noValue': 'Сейчас никто не рисует'}, options=TABLE, tf=order(who, 'Мазков'))
y += 5

row('Кто что нарисовал')
names = {'Time': 'Когда', 'who': 'Кто', 'from': 'Откуда', 'os': 'Устройство', 'tools': 'Чем', 'colors': 'Цвета', 'where': 'Где', 'n': 'Мазков', 'm': 'Метров', 'at': 'at', 'x': 'x', 'y': 'y'}
panel('table', 'Лента', 0, 14, 13, [logs(feed('paint'))], ds=LOKI, hint='Одна строка это до трёх минут рисования одного человека. Нажми на место, чтобы увидеть этот миг в таймлапсе: он отстаёт до получаса',
      defaults={'noValue': 'Пока пусто'}, options=TABLE, tf=pick(names), overrides=[col('Когда', width=78, unit='time:HH:mm:ss'), col('Кто', width=52), col('Откуда', width=125), col('Устройство', width=98), col('Чем', width=140), col('Цвета', width=90), col('Мазков', width=68),
      col('Где', width=150, links=[{'title': 'Показать в таймлапсе', 'url': 'https://maxims.top/wall/history/?t=${__data.fields.at}&x=${__data.fields.x}&y=${__data.fields.y}&w=2600', 'targetBlank': True}])]
      + [{'matcher': {'id': 'byName', 'options': n}, 'properties': [{'id': 'custom.hidden', 'value': True}]} for n in ('at', 'x', 'y')])
panel('table', 'Художники за сутки', 14, 10, 13, [prom('sum by (who, from, os, tool) (wall_painter_strokes)', instant=True, table=True), prom('(time() - sum by (who, from, os, tool) (wall_painter_seen)) * 1000', instant=True, table=True, ref='B')],
      hint='Номер человека тот же, что на странице модератора. Страна и устройство определяются по совпадению времени, изредка возможна ошибка', options=TABLE,
      tf=[{'id': 'merge', 'options': {}}] + order({'who': 'Кто', 'from': 'Откуда', 'os': 'Устройство', 'tool': 'Чаще всего', 'Value #A': 'Мазков', 'Value #B': 'Был'}, 'Мазков'),
      overrides=[col('Кто', width=55), col('Откуда', width=130), col('Устройство', width=100), col('Чаще всего', width=100), col('Мазков', width=75), col('Был', unit='time:DD.MM HH:mm')])
y += 13
lines('Людей на стене', 0, 12, 8, [prom('max_over_time(wall_online[$__interval])', 'На стене'), prom('max_over_time(wall_painting_now[$__interval])', 'Рисуют', ref='B')], 'people', {'На стене': BLUE, 'Рисуют': ORANGE})
lines('Мазков в минуту', 12, 12, 8, [prom('sum(rate(wall_strokes_total{tool!="Потёки"}[2m])) * 60', 'Мазков в минуту')], colors={'Мазков в минуту': BLUE}, dec=0)
y += 8

row('Откуда и чем')
BOT = '(?i)bot|crawl|spider|preview|python|curl|headless|facebookexternal|monitor'
bars('Страны за сутки', 0, 7, 10, prom('sort_desc(topk(12, sum by (from) (wall_visits_24h)))', '{{from}}', True), hint='Открытия страницы, а не люди: один человек может зайти несколько раз')
bars('С каких сайтов пришли за сутки', 7, 6, 10, {'refId': 'A', 'datasource': LOKI, 'queryType': 'instant', 'legendFormat': '{{site}}', 'expr':
     'topk(12, sum by (site) (count_over_time({job="nginx", level="info"} |~ `"GET /wall/(\\?\\S*)? HTTP` | regexp `" (?P<code>\\d+) \\d+ "(?:(?:https?|android-app)://(?:www\\.)?(?P<site>[^/"]+)[^"]*|[^"]*)" "(?P<ua>[^"]*)"$` | ua !~ `' + BOT + '` | site !~ `[0-9.:]+` | label_format site=`{{ if eq .site "" }}напрямую{{ else if eq .site "com.reddit.frontpage" }}приложение Reddit{{ else if eq .site "com.google.android.googlequicksearchbox" }}приложение Google{{ else if eq .site "com.linkedin.android" }}приложение LinkedIn{{ else if eq .site "maxims.top" }}сайт maxims.top{{ else }}{{ .site }}{{ end }}` [24h])))'},
     c=ORANGE, ds=LOKI, frame=True, hint='Напрямую: набрали адрес, открыли из закладок или из приложения, которое не говорит, откуда ссылка')
bars('Инструменты за всё время', 13, 6, 10, prom('sort_desc(sum by (tool) (wall_strokes_total{tool!="Потёки"}))', '{{tool}}', True), c=AQUA)
bars('Устройства за сутки', 19, 5, 5, prom('sort_desc(sum by (os) (wall_visits_24h))', '{{os}}', True), c=YELLOW)
y += 5
bars('Убрано со стены', 19, 5, 5, prom('wall_hidden_total', '{{by}}', True), c=BLUE, hint='Мазков за всё время')
y += 5

row('Как работает у людей')
lines('Сколько грузится стена', 0, 8, 8, [prom('wall_load_seconds', '{{os}}, {{who}}')], 's', {f'{o}, обычно': c for o, c in OS.items()} | {f'{o}, у медленных': c for o, c in OS.items()}, 'От открытия страницы до стены на экране, за сутки. «У медленных»: хуже только у одного из десяти', fill=0)
lines('Плавность рисования, кадров в секунду', 8, 8, 8, [prom('wall_fps', '{{os}}, {{who}}')], 'short', {f'{o}, обычно': c for o, c in OS.items()} | {f'{o}, у медленных': c for o, c in OS.items()}, 'Во время мазков, за последние 15 минут. 60 отлично, ниже 20 уже дёргается', fill=0, dec=0)
lines('Нагрузка на память телефона', 16, 8, 8, [prom('wall_live_tiles', '{{os}}')], 'short', OS, 'Сколько кусков стены держит в памяти самый загруженный. До починки 2 января телефоны падали после двухсот', fill=0, dec=0)
for p in panels[-3:-1]: p['fieldConfig']['overrides'].append({'matcher': {'id': 'byRegexp', 'options': '.*у медленных'}, 'properties': [{'id': 'custom.lineStyle', 'value': {'fill': 'dash', 'dash': [8, 6]}}]})
y += 8

row('Сервер')
stat('Ответ сервера', 0, 4, 'wall_health_ms', steps((None, GOOD), (100, WARN), (500, BAD)), 'ms', True, dec=0)
stat('Задержка связи', 4, 4, 'wall_lag_ms', steps((None, GOOD), (50, WARN), (200, BAD)), 'ms', True, 'Насколько сервер опаздывает, раздавая чужие мазки', 0)
stat('Ждут разбора жалоб', 8, 4, 'wall_reports_waiting', steps((None, GOOD), (1, BAD)), hint='Разобрать: maxims.top/wall/admin')
stat('Ошибок за сутки', 12, 4, 'vector(0)', steps((None, GOOD), (10, WARN), (100, BAD)), hint='Ответы 4xx и 5xx на адреса стены')
panels[-1]['targets'] = [{'refId': 'A', 'datasource': LOKI, 'queryType': 'instant', 'expr': 'sum(count_over_time({job="nginx", level="info"} |~ `"(GET|POST) /wall/\\S* HTTP[^"]*" (4|5)\\d\\d ` !~ `" 499 ` !~ `' + BOT + '` !~ `/wall/admin` [24h])) or vector(0)'}]; panels[-1]['datasource'] = LOKI
stat('Таймлапс обновлён', 16, 4, 'wall_history_age_seconds', steps((None, 'text')), 's', hint='Сколько времени назад. Если никто не рисует, обновлять нечего', dec=0)
stat('Свободно на диске', 20, 4, 'wall_disk_free_bytes', steps((None, BAD), (20e9, WARN), (40e9, GOOD)), 'bytes', hint='Ниже 20 ГБ таймлапс сам остановится', dec=0)
y += 4
PART = {'Сервер стены': BLUE, 'Таймлапс': ORANGE, 'Показатели': AQUA}
lines('Процессор, занято ядер', 0, 8, 8, [prom('rate(wall_cpu_seconds_total[1m])', '{{part}}')], 'short', PART, 'На машине 4 ядра. Серверу стены разрешено 2,5, таймлапсу одно', stack=True, dec=2)
lines('Память сервера', 8, 8, 8, [prom('wall_mem_bytes', '{{part}}')], 'bytes', PART, 'Серверу стены разрешено 2 ГБ', fill=0, limit=2 * 2**30)
lines('Место на диске', 16, 8, 8, [prom('wall_disk_bytes', '{{what}}')], 'bytes', {'Таймлапс': ORANGE, 'Журнал мазков': BLUE, 'Картинки стены': AQUA, 'Снимки': YELLOW}, stack=True, fill=25)
y += 8
visit = {'Time': 'Ушёл', 'who': 'Кто', 'from': 'Откуда', 'os': 'Устройство', 'min': 'Минут на стене', 'n': 'Мазков'}
panel('table', 'Кто заходил', 0, 12, 10, [logs(feed('visit'))], ds=LOKI, hint='Гость: смотрел, но не рисовал', defaults={'noValue': 'Пока пусто'}, options=TABLE, tf=pick(visit), overrides=[col('Ушёл', width=90, unit='time:HH:mm:ss')])
panel('logs', 'События и ошибки сервера', 12, 12, 10, [logs('{job="syslog"} |~ `(node|wall-feed)\\[\\d+\\]: \\{"ev":"(start|stop|fatal|reject|admin|admin-error|flag|metrics-error)"` | regexp `^(?P<ts>\\S+) \\S+ \\S+\\[\\d+\\]: (?P<msg>\\{.*\\})$` ' + FRESH + ' | line_format `{{.msg}}` | json | line_format `' + SAY + '`', 100)], ds=LOKI,
      options={'showTime': True, 'wrapLogMessage': True, 'sortOrder': 'Descending', 'dedupStrategy': 'none', 'enableLogDetails': False})
y += 10

link = lambda t, u: {'type': 'link', 'title': t, 'url': u, 'targetBlank': True, 'icon': 'external link'}
board = {'uid': 'lennon-wall', 'title': 'Стена Леннона', 'tags': ['wall'], 'timezone': 'browser', 'refresh': '10s', 'time': {'from': 'now-6h', 'to': 'now'}, 'schemaVersion': 41, 'panels': panels, 'editable': True, 'graphTooltip': 1,
         'links': [link('Стена', 'https://maxims.top/wall/'), link('Таймлапс', 'https://maxims.top/wall/history/'), link('Модератор', 'https://maxims.top/wall/admin')]}
r = urllib.request.Request(URL + '/api/dashboards/db', method='POST', data=json.dumps({'dashboard': board, 'overwrite': True, 'message': 'tools/grafana/dashboard.py'}).encode(), headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json'})
try: print(json.loads(urllib.request.urlopen(r).read())['url'])
except urllib.error.HTTPError as e: raise SystemExit(f'{e.code} {e.read().decode()[:800]}')
