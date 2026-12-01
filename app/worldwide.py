"""Temporary tunnel and expiring room directory; no embedded credentials."""
import base64, asyncio, json, os, re, secrets, shutil, subprocess, sys, urllib.request, urllib.error
from pathlib import Path
from urllib.parse import urlsplit

BASE = Path(getattr(sys, '_MEIPASS', Path(__file__).resolve().parent.parent))
leases = {}

def directory():
    p = BASE / 'templates' / 'room-directory.txt'
    url = (os.getenv('PENTAGON_DIRECTORY_URL') or (p.read_text().strip() if p.exists() else '')).rstrip('/')
    u = urlsplit(url)
    if u.scheme != 'https' or not u.hostname or u.username or u.password or u.path or u.query or u.fragment:
        raise RuntimeError('Worldwide room directory is not configured. See WORLDWIDE.md.')
    return url

def call(code, method='GET', data=None):
    req = urllib.request.Request(directory()+'/rooms/'+code, data=json.dumps(data).encode() if data else None, headers={'Content-Type':'application/json'}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=12) as r: return json.load(r)
    except urllib.error.HTTPError as e:
        raise RuntimeError('Room not found or expired.' if e.code==404 else 'Room code already registered.' if e.code==409 else 'Room directory rejected the request.') from e

def valid_endpoint(url):
    return bool(re.fullmatch(r'https://[a-z0-9-]+\.trycloudflare\.com',url))

def binary():
    name='cloudflared.exe' if sys.platform=='win32' else 'cloudflared'
    for p in (BASE/'network-bin'/name, Path(sys.executable).parent/'network-bin'/name):
        if p.is_file(): return str(p)
    found = shutil.which(name)
    if found: return found
    if sys.platform == 'win32':
        for root in (os.getenv('ProgramFiles'), os.getenv('ProgramFiles(x86)'), os.getenv('LOCALAPPDATA')):
            if root:
                for folder in ('cloudflared', 'Cloudflare/cloudflared', 'Programs/cloudflared'):
                    p = Path(root) / folder / name
                    if p.is_file(): return str(p)
    return None

def encode_invite(code, url):
    if not re.fullmatch(r'[A-Z0-9]{6}', code) or not valid_endpoint(url):
        raise ValueError('Invalid invitation details.')
    host = url.removeprefix('https://').removesuffix('.trycloudflare.com')
    return 'PI1-' + base64.urlsafe_b64encode((code + ':' + host).encode()).decode().rstrip('=')

def decode_invite(invite):
    if not re.fullmatch(r'PI1-[A-Za-z0-9_-]{1,160}', invite):
        raise ValueError('Invalid worldwide invitation.')
    try:
        payload = invite[4:]
        code, host = base64.urlsafe_b64decode(payload + '=' * (-len(payload)%4)).decode('ascii').split(':')
        url = 'https://' + host + '.trycloudflare.com'
        if encode_invite(code, url) != invite: raise ValueError()
        return code, url
    except (ValueError, UnicodeError) as e:
        raise ValueError('Invalid worldwide invitation.') from e

def invitation(code):
    lease = leases.get(code)
    if lease and lease[0].returncode is None: return encode_invite(code, lease[1])
    return ''

async def stop(code):
    lease=leases.pop(code,None)
    if not lease:return
    proc, url, task=lease
    if task is not asyncio.current_task(): task.cancel()
    if proc.returncode is None:
        proc.terminate()
        try: await asyncio.wait_for(proc.wait(),5)
        except asyncio.TimeoutError: proc.kill(); await proc.wait()

async def start(code, port, alive):
    if invitation(code):return invitation(code)
    exe=binary()
    if not exe:raise RuntimeError('Cloudflared is missing. Install it or use a bundled installer. See WORLDWIDE.md.')
    proc=await asyncio.create_subprocess_exec(exe,'tunnel','--url',f'http://127.0.0.1:{port}','--no-autoupdate',stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.STDOUT, **({"creationflags": subprocess.CREATE_NO_WINDOW} if sys.platform == "win32" else {}))
    async def read_url():
        while True:
            line=await proc.stdout.readline()
            if not line:raise RuntimeError('Tunnel exited before connecting.')
            m=re.search(rb'https://[a-z0-9-]+\.trycloudflare\.com',line)
            if m:return m.group().decode()
    try:
        url=await asyncio.wait_for(read_url(),45)
    except BaseException:
        if proc.returncode is None:
            proc.terminate()
            try: await asyncio.wait_for(proc.wait(),5)
            except asyncio.TimeoutError: proc.kill(); await proc.wait()
        raise
    async def monitor():
        async def drain():
            while await proc.stdout.readline():pass
        reader=asyncio.create_task(drain())
        try:
            await asyncio.sleep(1)
            while alive() and proc.returncode is None: await asyncio.sleep(2)
        finally:
            reader.cancel()
            if leases.get(code, (None,))[0] is proc: await stop(code)
    leases[code]=(proc,url,asyncio.create_task(monitor()))
    return invitation(code)
