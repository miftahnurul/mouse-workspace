"""Operate the signed-in Muse web interface in one isolated browser per profile."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Lock
from time import monotonic
from urllib.parse import urlsplit
import os
import re
import secrets

from playwright.sync_api import sync_playwright, Error as BrowserError

HOME = 'https://muse.ai/'
sessions = {}
registry_lock = Lock()

EDITOR = ('textarea:visible, [contenteditable="true"]:visible, [role="textbox"]:visible')
LOGIN = '[data-testid="native-auth-access-pane"]:visible, input[type=password]:visible'
STOP = '[data-testid="hatch-composer-stop-button"]:visible, [role=log] [aria-busy=true]:visible'
APPROVAL = '[data-testid="hatch-inline-approval-card"]:visible'
MESSAGES = """() => Array.from(document.querySelectorAll('[role=log] [data-message-item]')).slice(-50).map(node => {
    const copy = node.cloneNode(true);
    copy.querySelectorAll('button,script,style,svg,[data-copy-exclude],[aria-hidden=true]').forEach(el => el.remove());
    copy.querySelectorAll('br,p,li,div,pre,h1,h2,h3,tr').forEach(el => el.append(String.fromCharCode(10)));
    return {id: node.dataset.messageId, role: node.dataset.messageRole,
            text: copy.textContent.trim().replace(/^(user|assistant) message:\s*/i, '')};
})"""


def parse_quota(text):
    text = ' '.join(text.lower().split())
    number = r'(\d{1,3}(?:[.,]\d+)?)\s*%'
    for label, used in [(r'(?:remaining|left|tersisa|sisa)', False),
                        (r'(?:used|consumed|terpakai|digunakan)', True)]:
        for pattern in (number + r'\s*' + label, label + r'\s*:?\s*' + number):
            found = re.search(pattern, text)
            if found:
                value = float(found[1].replace(',', '.'))
                if value <= 100:
                    return f'{100 - value if used else value:g}%'
    if re.search(r'usage limit reached|batas penggunaan tercapai|kuota habis', text):
        return '0%'
    if re.search(r'unlimited usage|penggunaan tanpa batas', text):
        return 'Tanpa batas'
    return None


def quota(page):
    # Read account controls only. Messages can contain arbitrary percentages.
    areas = page.locator('aside:visible, [role=menu]:visible, [role=dialog]:visible, [role=tooltip]:visible, '
                         '[role=alert]:visible, [data-testid*="usage" i]:visible, '
                         '[data-testid*="quota" i]:visible, [aria-label*="usage" i]:visible')
    for node in areas.all():
        if node.evaluate("e => !!(e.closest('[role=log]') || e.querySelector('[role=log]'))"):
            continue
        value = parse_quota(node.inner_text() + ' ' + (node.get_attribute('aria-label') or ''))
        if value:
            return value
    return None


def check_quota(page):
    value = quota(page)
    if value is not None:
        return value
    # Only open a dedicated usage viewer during a user-initiated check.
    usage = page.get_by_role('button', name=re.compile(
        r'^(usage|view usage|usage limits|penggunaan|lihat penggunaan|kuota)$', re.I))
    if usage.count() == 1 and not usage.evaluate("e => !!e.closest('[role=log]')"):
        usage.click(timeout=3000)
        for _ in range(8):
            page.wait_for_timeout(400)
            require_muse(page)
            value = quota(page)
            if value is not None:
                return value
    return None


def require_muse(page):
    if urlsplit(page.url).netloc not in ('muse.ai', 'www.muse.ai') or not page.url.startswith('https://'):
        raise ValueError('Buka Muse dan selesaikan login akun ini.')
    if page.locator(LOGIN).count():
        raise ValueError('Sesi belum aktif. Masuk kembali lewat Buka Muse.')


def read_reply(page, before, prompt):
    deadline = monotonic() + 180
    previous = None
    since = monotonic()
    seen = {m['id'] for m in before if m.get('id')}
    while monotonic() < deadline:
        page.wait_for_timeout(500)
        require_muse(page)
        if page.locator(APPROVAL).count():
            raise ValueError('Muse memerlukan persetujuan. Periksa jendela akun sebelum melanjutkan.')
        messages = page.evaluate(MESSAGES)
        users = [i for i, m in enumerate(messages) if m.get('role') == 'user']
        if not users:
            continue
        index = users[-1]
        user = messages[index]
        if user.get('id') in seen or (' '.join(user['text'].split()) != ' '.join(prompt.split())):
            continue
        if not user.get('id') and messages[:index+1] == before[:index+1]:
            continue
        replies = [m['text'] for m in messages[index+1:] if m.get('role') in ('assistant', 'model')
                   and m.get('id') not in seen and m['text']]
        text = '\n\n'.join(replies)
        if not text or page.locator(STOP).count() or previous != text:
            previous, since = text, monotonic()
        elif monotonic() - since >= 2:
            return text
    raise ValueError('Balasan belum terkonfirmasi. Periksa Muse sebelum mencoba ulang agar pesan tidak terkirim dua kali.')


def send(page, prompt):
    require_muse(page)
    if page.locator(STOP).count() or page.locator(APPROVAL).count():
        raise ValueError('Akun masih mengerjakan tugas atau menunggu persetujuan.')
    boxes = page.locator(EDITOR).all()
    editors = [box for box in boxes if box.is_editable() and not box.evaluate(
        """e => !!e.closest('[data-testid="hatch-side-chats-panel-content"], [role=dialog], [role=log], [role=search]')""")]
    if len(editors) != 1:
        raise ValueError('Buka chat utama Muse dan pastikan hanya satu kolom pesan aktif.')
    box = editors[0]
    if box.evaluate('e => (e.value || e.innerText || "").trim()'):
        raise ValueError('Ada draf di Muse. Simpan atau kosongkan draf sebelum mengirim.')
    before = page.evaluate(MESSAGES)
    box.fill(prompt)
    button = page.locator('button[data-testid*="send" i]:visible, button[aria-label^="Send" i]:visible, '
                          'button[aria-label^="Kirim" i]:visible, form button[type=submit]:visible')
    require_muse(page)
    if button.count() != 1:
        raise ValueError('Tombol kirim belum bisa dipastikan. Periksa draf di Muse.')
    button.click(timeout=5000)
    return read_reply(page, before, prompt)


class Session:
    def __init__(self, identifier):
        self.directory = Path(os.environ['LOCALAPPDATA']) / 'Mouse Workspace' / 'Muse' / identifier
        self.worker = ThreadPoolExecutor(max_workers=1)
        self.lock = Lock()
        self.driver = None
        self.page = None

    def run(self, task, prompt):
        if self.driver is None:
            self.driver = sync_playwright().start()
        if self.page is not None and not self.page.is_closed():
            try:
                self.page.wait_for_timeout(10)
            except BrowserError:
                self.page = None
        if self.page is None or self.page.is_closed():
            if self.page is not None:
                self.page.context.close()
            channel = 'chrome' if (Path(os.environ['ProgramFiles']) / 'Google/Chrome/Application/chrome.exe').exists() else 'msedge'
            browser = self.driver.chromium.launch_persistent_context(
                self.directory, channel=channel, headless=False, no_viewport=True,
                chromium_sandbox=True, args=['--no-first-run', '--no-default-browser-check'])
            self.page = browser.pages[0] if browser.pages else browser.new_page()
            self.page.set_default_timeout(8000)
            self.page.goto(HOME, wait_until='domcontentloaded', timeout=45000)
        page = self.page
        if task == 'open':
            page.bring_to_front()
            return {}
        require_muse(page)
        if task == 'chat':
            page.locator(EDITOR + ', ' + LOGIN).first.wait_for(timeout=15000)
            answer = send(page, prompt)
            try:
                remaining = quota(page)
            except BrowserError:
                remaining = None
            return {'text': answer, 'remaining': remaining}
        return {'remaining': check_quota(page)}


def handle_muse(task, data):
    identifier = data.get('id')
    if task == 'open' and not identifier:
        identifier = secrets.token_hex(16)
    if not isinstance(identifier, str) or not re.fullmatch('[a-f0-9]{32}', identifier):
        raise ValueError('ID sesi Muse tidak valid.')
    prompt = data.get('prompt')
    if task == 'chat' and (not isinstance(prompt, str) or not prompt.strip()):
        raise ValueError('Isi prompt terlebih dahulu.')
    with registry_lock:
        if identifier not in sessions:
            sessions[identifier] = Session(identifier)
        session = sessions[identifier]
    if not session.lock.acquire(blocking=False):
        raise ValueError('Profil sedang digunakan. Tunggu hingga selesai.')
    try:
        result = session.worker.submit(session.run, task, prompt).result()
        return {'id': identifier, **result}
    except BrowserError:
        raise ValueError('Periksa koneksi dan jendela Muse. Tutup jendela profil lama jika masih terbuka. Cek chat sebelum mengirim ulang.') from None
    finally:
        session.lock.release()
