"""Жалобы со стены в Telegram: правило Grafana «Жалоба на стене» → получатель Max. python3 tools/grafana/flag_alert.py
Сервер пишет в журнал {"ev":"flag",...}, он попадает в Loki (job=syslog). Строка закреплена за началом записи:
замеры клиентов тоже идут в журнал, подделать жалобу ими нельзя."""
import json, os, urllib.request, urllib.error
URL = 'http://localhost:7000'
TOKEN = open(os.path.expanduser('~/.config/mcp-grafana/token')).read().strip()
LOKI, UID, NAME = 'P8E80F9AEF21F6940', 'wall-flag', 'Жалоба на стене'
WHY = ['оскорбление или ненависть', 'непристойность', 'реклама или спам', 'испортили чужую работу', 'другое']

def call(method, path, body=None):
    r = urllib.request.Request(URL + path, method=method, data=None if body is None else json.dumps(body).encode(),
        headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json', 'X-Disable-Provenance': 'true'})
    try:
        with urllib.request.urlopen(r) as a: return json.loads(a.read() or b'null')
    except urllib.error.HTTPError as e:
        if method == 'GET' and e.code == 404: return None
        raise SystemExit(f'{method} {path}: {e.code} {e.read().decode()[:500]}')

# Короткий текст только для этого правила, остальные ветки шаблона не меняются
t = next(x for x in call('GET', '/api/v1/provisioning/templates') if x['name'] == 'games-join')
if NAME not in t['template']:
    open(os.path.join(os.path.dirname(__file__), '../../build/grafana-template-before-wall.json'), 'w').write(json.dumps(t, ensure_ascii=False))
    mark = '{{ define "default.message" }}{{ if eq .CommonLabels.alertname "Вход в игру" }}'
    assert t['template'].count(mark) == 1
    mine = ('{{ define "default.message" }}{{ if eq .CommonLabels.alertname "' + NAME + '" }}{{ range .Alerts.Firing }}{{ .Annotations.summary }}\n{{ end }}'
            '[Разобрать](https://maxims.top/wall/admin){{ else if eq .CommonLabels.alertname "Вход в игру" }}')
    call('PUT', '/api/v1/provisioning/templates/games-join', {'template': t['template'].replace(mark, mine), 'version': t['version']})

what = ''.join(('{{ if' if i == 0 else '{{ else if') + f' eq .reason "{i}" }}}}{w}' for i, w in enumerate(WHY[:4])) + '{{ else }}' + WHY[4] + '{{ end }}'
expr = ('sum by (stroke, what) (count_over_time({job="syslog"} |= `{"ev":"flag"` '
        '| regexp `^(?P<ts>\\S+) \\S+ node\\[\\d+\\]: \\{"ev":"flag","stroke":(?P<stroke>\\d+),"reason":(?P<reason>\\d)\\}$` | stroke!="" '
        '| label_format lag=`{{ sub (__timestamp__ | unixEpoch) (toDate "2006-01-02T15:04:05.999999Z07:00" .ts | unixEpoch) }}` | lag < 120 '
        '| label_format what=`' + what + '` [10m]))')
ds = lambda t, u: {'type': t, 'uid': u}
rule = {'uid': UID, 'title': NAME, 'orgID': 1, 'folderUID': 'games', 'ruleGroup': 'wall', 'condition': 'C', 'for': '0s', 'noDataState': 'OK', 'execErrState': 'KeepLast', 'isPaused': False,
    'annotations': {'summary': '🚩 Стена Леннона: жалоба на рисунок {{ $labels.stroke }}, {{ $labels.what }}'},
    'notification_settings': {'receiver': 'Max', 'group_by': ['alertname', 'grafana_folder'], 'group_wait': '10s', 'group_interval': '5m', 'repeat_interval': '5d'},
    'data': [
        {'refId': 'A', 'queryType': 'instant', 'relativeTimeRange': {'from': 600, 'to': 0}, 'datasourceUid': LOKI,
         'model': {'refId': 'A', 'datasource': ds('loki', LOKI), 'editorMode': 'code', 'expr': expr, 'queryType': 'instant', 'intervalMs': 1000, 'maxDataPoints': 43200}},
        {'refId': 'C', 'relativeTimeRange': {'from': 0, 'to': 0}, 'datasourceUid': '__expr__',
         'model': {'refId': 'C', 'type': 'threshold', 'expression': 'A', 'datasource': ds('__expr__', '__expr__'), 'intervalMs': 1000, 'maxDataPoints': 43200,
                   'conditions': [{'evaluator': {'type': 'gt', 'params': [0]}}]}}]}
there = call('GET', f'/api/v1/provisioning/alert-rules/{UID}')
call('PUT' if there else 'POST', '/api/v1/provisioning/alert-rules' + (f'/{UID}' if there else ''), rule)
g = call('GET', '/api/v1/provisioning/folder/games/rule-groups/wall')
if g['interval'] != 60: call('PUT', '/api/v1/provisioning/folder/games/rule-groups/wall', {**g, 'interval': 60})
print('правило', 'обновлено' if there else 'создано')
