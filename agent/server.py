"""Local-only optional vision service. Run beside the built studio HTML."""
import argparse
import base64
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib import error, request
from urllib.parse import urlsplit

PATH = Path(__file__).resolve().parent / 'studio.html'
MODES = {
    'plan': """Read the single floor plan. Coordinates are image-normalized 0..1, origin top left.
Return JSON with walls (straight segments {x1,y1,x2,y2,kind}, kind wall/window/door; split at openings,
avoid duplicate or overlapping segments), rooms (non-overlapping interior rectangular zones {name,x,y,w,h};
for irregular shapes use interior rectangles avoiding exterior), summary (brief Chinese including uncertain areas).
Use only visible features. Room names in Chinese. Prefer visible labels such as 客厅/主卧/次卧/厨房/餐厅/卫生间/书房/走廊. Label uncertain rooms 房间 1, 房间 2, etc. Do not infer scale. Maximum 800 segments and 60 rooms.""",
    'design': """You are an interior designer. Modify the supplied current design according to the Chinese
instruction and optional selected reference frames. referenceStrength is 0 to 100, where
100 means match the appearance closely and 25 means subtle influence. Explicit user instructions have priority.
If given layoutIssues, address those geometry conflicts within scope without changing furniture size. Use recurring material, light,
furniture shape, colors and layout evidence. Do not claim exact matching or metric accuracy. Preserve
existing items and prior decisions unless the new instruction changes them. Never change architecture.
Return JSON {style:{},rooms:[],summary:"..."}: style is a PATCH to the selected scope.
A room with parts occupies only their union in absolute image coordinates, not its entire bounding box.
Allowed style keys: wall,floor,accent (6-digit hex); surface oak|walnut|stone|tile|concrete|terracotta|parquet|slate;
preset 托斯卡纳|美式|法国庄园|徽派|中国风|原木|奶油|现代|复古|工业|北欧 for architectural detailing
(Tuscan terracotta and arches, American walnut and panelling, French manor parquet, Huizhou slate
and dark beams, Chinese red lacquer and lattice). Omit preset unless changing style;
light warm|neutral|cool; form soft|linear; wallFinish paint|panel|brick|fluted. The rooms array carries individual changes
{index,style:{...partial overrides},items:[{kind,u,v,angle}]} where items is optional, replaces that room's
inventory only when provided. u,v are 0..1 inside the room; angle in degrees -360..360.
Allowed kinds sofa,coffee,bed,wardrobe,dining,desk,counter,sink,wc,plant,rug,lamp,pendant,track. Up to 30 per room.
Index is the original zero-based room index. Edit only the selected scope. Address named rooms
selectively. Choose placements with circulation and clearance in mind. Use a concise Chinese summary
describing specific changes, evidence and important limitations. Do not silently imply unsupported changes."""
}


MODES['review'] = MODES['design'] + """ The FIRST image is the rendered candidate from this app.
Subsequent images are the user's references. Compare candidate to requested appearance, verify scope,
layout, circulation, material and color fidelity. Supply only corrective edits to the candidate.
If it already matches, return empty style and rooms and a brief Chinese review. Do not treat
the candidate as a reference. Account for the app's schematic furniture and cutaway camera."""


def vision(mode, instruction, state, images):
    if mode not in MODES or not isinstance(instruction, str) or len(instruction) > 1600:
        raise ValueError('无效的设计请求')
    if not isinstance(state, dict) or len(json.dumps(state)) > 280000:
        raise ValueError('设计数据过大')
    if not isinstance(images, list) or len(images) > (5 if mode == 'review' else 4) or (mode == 'plan' and len(images) != 1) or (mode == 'review' and not images):
        raise ValueError('输入图片数量不正确')
    content = [{'type': 'input_text', 'text': json.dumps(
        {'instruction': instruction, 'scene': state}, ensure_ascii=False)}]
    for data in images:
        prefix = 'data:image/jpeg;base64,'
        if not isinstance(data, str) or not data.startswith(prefix):
            raise ValueError('需要 JPEG 画面')
        raw = base64.b64decode(data[len(prefix):], validate=True)
        if not raw.startswith(b'\xff\xd8\xff') or len(raw) > 2000000:
            raise ValueError('JPEG 画面无效或过大')
        content.append({'type': 'input_image', 'image_url': data})
    key = os.environ.get('OPENAI_API_KEY')
    if not key:
        raise ValueError('服务尚未设置 OPENAI_API_KEY，请使用本地模式')
    payload = {'model': os.getenv('OPENAI_MODEL', 'gpt-4.1'), 'store': False,
               'instructions': MODES[mode], 'input': [{'role': 'user', 'content': content}],
               'text': {'format': {'type': 'json_object'}}, 'max_output_tokens': 12000}
    req = request.Request('https://api.openai.com/v1/responses', method='POST',
                          data=json.dumps(payload).encode(), headers={
                              'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json'})
    with request.urlopen(req, timeout=120) as resp:
        result = json.load(resp)
    if result.get('status') != 'completed':
        raise ValueError('模型未完成本次设计，请缩小范围后重试')
    output = ''.join(v['text'] for part in result.get('output', [])
                     for v in part.get('content', []) if v.get('type') == 'output_text')
    return json.loads(output)


class Handler(BaseHTTPRequestHandler):
    def allowed_host(self):
        return self.headers.get('Host') in {f'{h}:{self.server.server_port}' for h in ('localhost','127.0.0.1')}

    def respond(self, status, data, mime='application/json; charset=utf-8'):
        body = data if isinstance(data, bytes) else json.dumps(data, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self.allowed_host():
            return self.respond(403, {'error': '请使用本机地址'})
        route = urlsplit(self.path).path
        if route in ('/', '/studio.html') and PATH.exists():
            return self.respond(200, PATH.read_bytes(), 'text/html; charset=utf-8')
        if route == '/api/status':
            return self.respond(200, {'enabled': bool(os.getenv('OPENAI_API_KEY'))})
        return self.respond(404, {})

    def do_POST(self):
        if self.path != '/api/design':
            return self.respond(404, {})
        if not self.allowed_host() or self.headers.get('Origin') != 'http://' + self.headers['Host']:
            return self.respond(403, {'error': '请从本机设计页面发起请求'})
        try:
            n = int(self.headers.get('Content-Length', 0))
            if not 0 < n <= 9000000:
                return self.respond(413, {'error': '请求为空或过大'})
            data = json.loads(self.rfile.read(n))
            result = vision(data['mode'], data['instruction'], data['state'], data['images'])
            self.respond(200, result)
        except error.HTTPError as exc:
            self.respond(502, {'error': f'视觉服务返回 HTTP {exc.code}，请检查模型、额度和密钥'})
        except (ValueError, KeyError, TypeError) as exc:
            self.respond(400, {'error': str(exc)[:180]})
        except (OSError, TimeoutError):
            self.respond(502, {'error': '视觉服务连接失败或超时'})


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8765)
    args = parser.parse_args()
    if not PATH.exists():
        parser.exit(1, '缺少 studio.html，请先运行 python3 agent/build.py 或使用发行包。\n')
    server = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    print(f'打开 http://127.0.0.1:{server.server_port}', flush=True)
    server.serve_forever()
