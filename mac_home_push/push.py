import base64
import hashlib
import json
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo
import requests
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from pywebpush import webpush, WebPushException
from py_vapid import Vapid02

DATA = Path('/data')
KEY = DATA / 'vapid.pem'
HISTORY = DATA / 'history.json'
STATUS = 'sensor.mac_home_push_bridge'
CORE = 'http://supervisor/core/api'
URL = 'https://mac-home.vercel.app/'
DEVICE_ID = re.compile(r'^[a-f0-9-]{16,64}$')
ENTITY_ID = re.compile(r'^[a-z_]+\.[a-z0-9_]+$')
TZ = ZoneInfo('Europe/Berlin')

def b64(b):
    return base64.urlsafe_b64encode(b).decode().rstrip('=')

def atomic(path, content):
    tmp = path.with_suffix('.tmp')
    fd = os.open(tmp, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f:
        f.write(content)
    os.replace(tmp, path)

def load_key():
    if not KEY.exists():
        k = ec.generate_private_key(ec.SECP256R1())
        atomic(KEY, k.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode())
    k = serialization.load_pem_private_key(KEY.read_bytes(), password=None)
    return b64(k.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))

def valid_sub(s):
    try:
        u = urlsplit(s['endpoint'])
        h = u.hostname or ''
        # Only known browser push services, never arbitrary local/network URLs.
        allowed = h == 'fcm.googleapis.com' or h == 'updates.push.services.mozilla.com' or h.endswith('.push.apple.com') or h == 'web.push.apple.com'
        return (u.scheme == 'https' and allowed and not u.username and not u.password and u.port in (None, 443) and not u.fragment
                and len(s['endpoint']) < 4096 and all(re.fullmatch(r'[A-Za-z0-9_-]{16,200}', s['keys'][k]) for k in ('auth','p256dh')))
    except (ValueError, KeyError, TypeError):
        return False

def devices():
    raw = json.loads((DATA / 'options.json').read_text())
    ds = json.loads(raw.get('devices_json','[]'))
    if not isinstance(ds, list):
        raise ValueError('invalid device list')
    return [d for d in ds[:20] if isinstance(d,dict) and DEVICE_ID.fullmatch(str(d.get('id',''))) and valid_sub(d.get('subscription',{})) and isinstance(d.get('prefs'),dict)]

def history():
    if HISTORY.exists():
        # Fail closed on corruption instead of accidentally repeating all messages.
        v = json.loads(HISTORY.read_text())
        if not isinstance(v,dict):
            raise ValueError('invalid history')
        return v
    return {}

def write_history(h):
    atomic(HISTORY, json.dumps(h, ensure_ascii=False, separators=(',',':')))

def state(s):
    return str(s.get('state','')).lower()

def known(s):
    return state(s) not in ('','unknown','unavailable') and not s.get('attributes',{}).get('restored',False)

def name(s):
    return str(s.get('attributes',{}).get('friendly_name') or s.get('entity_id','Gerät'))[:120]

def changed(s):
    return str(s.get('last_changed',''))

def since(s, now):
    try:
        return max(0, now - datetime.fromisoformat(changed(s).replace('Z','+00:00')).timestamp())
    except (ValueError, TypeError):
        return 0

def bounded(x, low, high, default):
    try:
        return max(low,min(high,int(x)))
    except (TypeError,ValueError,OverflowError):
        return default

def quiet(p, now):
    if not p.get('quiet'):
        return False
    a,b = p.get('quietStart','22:00'),p.get('quietEnd','07:00')
    if not all(isinstance(t,str) and re.fullmatch(r'(?:[01][0-9]|2[0-3]):[0-5][0-9]',t) for t in (a,b)):
        return False
    t = datetime.fromtimestamp(now,TZ).strftime('%H:%M')
    return (a <= t < b) if a < b else (t >= a or t < b) if a != b else False

def low(s, level):
    if not known(s) or s.get('attributes',{}).get('device_class')!='battery':
        return False
    if str(s.get('entity_id','')).startswith('binary_sensor.'):
        return state(s)=='on'
    try:
        if s.get('attributes',{}).get('unit_of_measurement') not in ('%',None):
            return False
        return 0 <= float(state(s)) <= level
    except (ValueError,TypeError):
        return False

def match_ids(p,k):
    v=p.get(k,[])
    return set(i for i in v if isinstance(i,str) and ENTITY_ID.fullmatch(i)) if isinstance(v,list) else set()

def event_token(kind,s):
    return hashlib.sha256((kind+'|'+s.get('entity_id','')+'|'+changed(s)).encode()).hexdigest()

def evaluate(p, states, old, mem, now):
    """Pure event selection. Current conditions survive restart; transition events don't replay."""
    out=[]
    sent=mem.setdefault('sent',{})
    battery=mem.setdefault('battery',{})
    def add(kind,s,body,critical=False,token=None):
        token=token or event_token(kind,s)
        if token not in sent and (critical or not quiet(p,now)):
            out.append((token,body,critical))
    windows=match_ids(p,'windows')
    for eid in windows:
        s=states.get(eid,{})
        if not known(s) or not eid.startswith('binary_sensor.'):
            continue
        d=s.get('attributes',{}).get('device_class')
        if d not in ('window','door','opening') or s.get('attributes',{}).get('assumed_state'):
            continue
        if p.get('windowOpen') and state(s)=='on' and since(s,now)>=bounded(p.get('windowDelay'),0,1440,15)*60:
            mins=bounded(p.get('windowDelay'),0,1440,15)
            add('open',s,name(s)+' ist '+('seit mindestens '+str(mins)+' Min. ' if mins else '')+'geöffnet.')
        if p.get('windowClosed') and state(s)=='off' and state(old.get(eid,{}))=='on':
            add('closed',s,name(s)+' ist wieder geschlossen.')
    for eid,s in states.items():
        attr=s.get('attributes',{})
        if not known(s):
            continue
        if p.get('smoke') and eid.startswith('binary_sensor.') and attr.get('device_class')=='smoke' and state(s)=='on':
            add('smoke',s,'Rauch erkannt: '+name(s)+'. Prüfe sofort den Rauchmelder.',True)
        if p.get('battery') and attr.get('device_class')=='battery':
            if low(s,bounded(p.get('batteryLevel'),1,100,20)):
                if eid not in battery:
                    battery[eid]=event_token('battery',s)
                level=state(s)+' %' if eid.startswith('sensor.') else 'niedrig'
                add('battery',s,name(s)+': Batteriestand '+level+'.',token=battery[eid])
            else:
                battery.pop(eid,None)
    done=states.get(p.get('robotDoneEntity'),{})
    if p.get('robotDone') and known(done) and state(done) in ('completed','abgeschlossen') and state(old.get(done.get('entity_id'),{})) not in ('','unknown','unavailable','completed','abgeschlossen'):
        add('robot_done',done,'Der Praktikant hat die Reinigung beendet.')
    err=states.get(p.get('robotErrorEntity'),{})
    good=('','unknown','unavailable','no_error','kein_fehler','kein fehler','off','0','none')
    if p.get('robotError') and known(err) and state(err) not in good:
        add('robot_error',err,'Der Praktikant meldet eine Störung: '+name(err)+'.')
    # A true vacuum error state is a safe fallback, never infer completion from docking.
    vac=states.get('vacuum.der_praktikant',{})
    if p.get('robotError') and known(vac) and state(vac)=='error' and (not known(err) or state(err) in good):
        add('vacuum_error',vac,'Der Praktikant meldet eine Störung.')
    return out

class NoRedirect(requests.Session):
    def request(self,*args,**kwargs):
        kwargs['allow_redirects']=False
        return super().request(*args,**kwargs)

def send(d,body,critical=False):
    if not valid_sub(d.get('subscription',{})):
        return 'ungültiger Push-Zugang'
    try:
        response=webpush(subscription_info=d['subscription'],data=json.dumps({'title':'MAC Home','body':body,'url':URL},ensure_ascii=False),vapid_private_key=Vapid02(private_key=serialization.load_pem_private_key(KEY.read_bytes(),password=None),conf={'no-strict':True}),vapid_claims={'sub':URL},ttl=120 if critical else 600,timeout=12,requests_session=NoRedirect())
        return 'ok' if 200<=response.status_code<300 else 'Push-Dienst HTTP '+str(response.status_code)
    except WebPushException as e:
        c=e.response.status_code if e.response is not None else None
        return 'Zugang abgelaufen' if c in (404,410) else 'Push-Dienst HTTP '+str(c or 'Fehler')
    except Exception:
        return 'Versand fehlgeschlagen'

def main():
    public=load_key()
    ds=devices()
    h=history()
    active={d['id'] for d in ds}
    h={k:v for k,v in h.items() if k in active and isinstance(v,dict)}
    session=requests.Session()
    session.headers.update({'Authorization':'Bearer '+os.environ['SUPERVISOR_TOKEN']})
    old={}
    last_status=0
    retry={}
    previous_history=''
    while True:
        now=time.time()
        try:
            r=session.get(CORE+'/states',timeout=10)
            r.raise_for_status()
            states={s['entity_id']:s for s in r.json() if isinstance(s,dict) and 'entity_id' in s}
            for d in ds:
                mem=h.setdefault(d['id'],{})
                revision=str(d.get('revision',''))
                mem['revision']=revision
                if mem.get('test_nonce')!=d.get('test_nonce') and d.get('test_nonce'):
                    mem['test_nonce']=d['test_nonce']
                    mem['test_result']=send(d,'Test erfolgreich: MAC Home kann dir Mitteilungen schicken.')
                    write_history(h)
                p=d['prefs']
                if not p.get('enabled',False):
                    continue
                for token,body,critical in evaluate(p,states,old,mem,now):
                    k=(d['id'],token)
                    if retry.get(k,0)>now:
                        continue
                    result=send(d,body,critical)
                    mem['last_result']=result
                    if result=='ok':
                        mem.setdefault('sent',{})[token]=now
                        retry.pop(k,None)
                    else:
                        retry[k]=now+(3600 if result=='Zugang abgelaufen' else 60)
                mem['sent']={k:v for k,v in sorted(mem.get('sent',{}).items(),key=lambda x:x[1])[-1000:]}
            old=states
            serialized=json.dumps(h, ensure_ascii=False, separators=(',',':'))
            if serialized!=previous_history:
                atomic(HISTORY, serialized)
                previous_history=serialized
            if now-last_status>=40:
                attrs={'friendly_name':'MAC Home Push','public_key':public,'heartbeat':datetime.now(timezone.utc).isoformat(),
                    'devices':{d['id']:{'revision':h[d['id']].get('revision'),'test_nonce':h[d['id']].get('test_nonce'),'test_result':h[d['id']].get('test_result'),'last_result':h[d['id']].get('last_result')} for d in ds}}
                r=session.post(CORE+'/states/'+STATUS,json={'state':'ready','attributes':attrs},timeout=10)
                r.raise_for_status()
                last_status=now
        except Exception as e:
            # No credentials or endpoint URLs in logs.
            print('Home Assistant Push: '+type(e).__name__,flush=True)
            old={}
        time.sleep(5)

if __name__=='__main__':
    main()
