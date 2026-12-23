"""Mouse Workspace: local-only HTTP bridge and Windows credential storage."""
import ctypes as c
from ctypes import wintypes as w
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from muse import handle_muse
from pathlib import Path
import re
import secrets
import sys
from urllib import request, error
import webbrowser

ROOT = Path(__file__).resolve().parent
HOST = '127.0.0.1:8765'
ORIGIN = 'http://' + HOST
FILES = {'index.html', 'styles.css', 'app.js', 'dm-sans.woff2', 'mouse-mw.png'}
PROVIDERS = {
    'OpenAI': 'https://api.openai.com/v1/',
    'Gemini': 'https://generativelanguage.googleapis.com/v1beta/openai/',
}


class Credential(c.Structure):
    _fields_ = [
        ('flags', w.DWORD), ('kind', w.DWORD), ('target', w.LPWSTR),
        ('comment', w.LPWSTR), ('modified', w.FILETIME), ('size', w.DWORD),
        ('blob', c.c_void_p), ('persist', w.DWORD), ('count', w.DWORD),
        ('attributes', c.c_void_p), ('alias', w.LPWSTR), ('username', w.LPWSTR)
    ]


vault = c.WinDLL('Advapi32', use_last_error=True)
vault.CredWriteW.argtypes = [c.POINTER(Credential), w.DWORD]
vault.CredReadW.argtypes = [w.LPCWSTR, w.DWORD, w.DWORD, c.POINTER(c.POINTER(Credential))]
vault.CredDeleteW.argtypes = [w.LPCWSTR, w.DWORD, w.DWORD]
vault.CredFree.argtypes = [c.c_void_p]
vault.CredFree.restype = None


def credential(provider, identifier, operation, key=None):
    if not re.fullmatch('[a-f0-9]{32}', identifier):
        raise ValueError('ID koneksi tidak valid.')
    target = f'MouseWorkspace/{provider}/{identifier}'
    if operation == 'save':
        raw = c.create_string_buffer(key.encode('ascii'))
        item = Credential(kind=1, target=target, username=provider, persist=2,
                          size=len(raw.value), blob=c.cast(raw, c.c_void_p))
        if not vault.CredWriteW(c.byref(item), 0):
            raise ValueError('Windows gagal menyimpan kunci.')
    elif operation == 'delete':
        if not vault.CredDeleteW(target, 1, 0) and c.get_last_error() != 1168:
            raise ValueError('Windows gagal menghapus kunci.')
    else:
        ptr = c.POINTER(Credential)()
        if not vault.CredReadW(target, 1, 0, c.byref(ptr)):
            raise ValueError('Kunci tidak ditemukan. Hubungkan ulang profil.')
        try:
            return c.string_at(ptr.contents.blob, ptr.contents.size).decode('ascii')
        finally:
            vault.CredFree(ptr)


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def remote(provider, key, payload=None):
    endpoint = 'models' if payload is None else 'chat/completions'
    req = request.Request(PROVIDERS[provider] + endpoint,
                          data=json.dumps(payload).encode() if payload else None,
                          headers={'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json'})
    try:
        with request.build_opener(NoRedirect).open(req, timeout=100) as response:
            return json.load(response)
    except error.HTTPError as exc:
        messages = {401: 'Kunci ditolak. Hubungkan ulang profil.',
                    403: 'Akses ditolak. Periksa izin kunci dan model.',
                    429: 'Batas penggunaan tercapai. Periksa kuota dan coba lagi nanti.',
                    400: 'Periksa model dan panjang percakapan.',
                    404: 'Model tidak ditemukan. Periksa ID model.'}
        raise ValueError(messages.get(exc.code, f'Penyedia mengalami gangguan (HTTP {exc.code}).')) from None
    except (OSError, ValueError):
        raise ValueError('Koneksi ke penyedia gagal. Periksa jaringan dan status permintaan.') from None


def api(route, data):
    if route == '/api/muse':
        return handle_muse('open', data)
    if route == '/api/muse/chat':
        return handle_muse('chat', data)
    if route == '/api/muse/quota':
        return handle_muse('quota', data)
    provider = data.get('provider')
    if provider not in PROVIDERS:
        raise ValueError('Penyedia tidak dikenal.')
    identifier = data.get('id', '')
    if route == '/api/delete':
        credential(provider, identifier, 'delete')
        return {}
    if route in ('/api/connect', '/api/check'):
        key = data.get('key', '') if route == '/api/connect' else credential(provider, identifier, 'read')
        if not re.fullmatch('[!-~]{8,2000}', key):
            raise ValueError('Periksa format kunci API.')
        models = sorted(row['id'] for row in remote(provider, key)['data'] if row.get('id'))
        if not models:
            raise ValueError('Tidak ada model yang dapat diakses.')
        if route == '/api/connect':
            identifier = secrets.token_hex(16)
            credential(provider, identifier, 'save', key)
        return {'id': identifier, 'models': models}
    if route != '/api/chat':
        raise ValueError('Permintaan tidak dikenal.')
    messages = data['messages']
    if not messages or not all(m['role'] in ('user', 'assistant') and isinstance(m['content'], str) for m in messages):
        raise ValueError('Percakapan tidak valid.')
    key = credential(provider, identifier, 'read')
    result = remote(provider, key, {'model': data['model'], 'messages': messages})
    text = result['choices'][0]['message']['content']
    if not isinstance(text, str) or not text.strip():
        raise ValueError('Model tidak mengembalikan teks. Pilih model percakapan.')
    return {'text': text, 'tokens': (result.get('usage') or {}).get('total_tokens')}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, status, body, mime='application/json'):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'")
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        name = 'index.html' if self.path == '/' else self.path[1:]
        if self.headers.get('Host') != HOST or name not in FILES:
            return self.respond(404, {})
        self.respond(200, (ROOT / name).read_bytes(), mimetypes.guess_type(name)[0] or 'application/octet-stream')

    def do_POST(self):
        if (self.headers.get('Host') != HOST or self.headers.get('Origin') != ORIGIN
                or self.headers.get_content_type() != 'application/json'):
            return self.respond(403, {})
        if self.path == '/api/exit':
            self.respond(200, {})
            self.server.shutdown()
            return
        try:
            length = int(self.headers.get('Content-Length', 0))
            if not 0 < length <= 4_000_000:
                return self.respond(413, {'error': 'Percakapan terlalu panjang.'})
            data = json.loads(self.rfile.read(length))
            result = api(self.path, data)
        except (json.JSONDecodeError, UnicodeError, TypeError, KeyError, IndexError, AttributeError):
            return self.respond(400, {'error': 'Format permintaan atau respons tidak valid.'})
        except ValueError as exc:
            return self.respond(400, {'error': str(exc)})
        self.respond(200, result)


if __name__ == '__main__':
    launch = '--open' in sys.argv or (getattr(sys, 'frozen', False) and '--no-open' not in sys.argv)
    if launch:
        try:
            with request.urlopen(ORIGIN, timeout=2) as page:
                if b'<title>Mouse Workspace</title>' in page.read(2048):
                    webbrowser.open(ORIGIN)
                    sys.exit(0)
        except OSError:
            pass
    with ThreadingHTTPServer(('127.0.0.1', 8765), Handler) as server:
        print('Mouse Workspace', ORIGIN, '· Ctrl+C untuk berhenti', flush=True)
        if launch:
            webbrowser.open(ORIGIN)
        server.serve_forever()

