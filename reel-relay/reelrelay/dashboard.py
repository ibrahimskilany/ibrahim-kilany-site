"""A small local web page to watch and control the app: http://127.0.0.1:8765

Standard library only, so it runs the same on Windows and on Android (Termux).
Look: dark, full-bleed rounded cards over blurred video frames, frosted-glass pill
buttons and a floating tab bar.
"""
from __future__ import annotations

import base64
import hmac
import html
import logging
import secrets
import tempfile
import threading
import urllib.parse
from collections import deque
from datetime import datetime, timedelta
from email.parser import BytesParser
from email.policy import HTTP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .captions import clean_text
from .db import utcnow
from .publishers import make_publisher
from .relay import Relay
from .wizard import SetupError, Wizard

log = logging.getLogger("reelrelay.dashboard")
MAX_UPLOAD = 1024 * 1024 * 1024  # 1 GB
QUIT_HOOK = None   # set by the desktop app: adds "Quit ReelRelay" to Settings

PLATFORM = {"youtube": "YouTube", "instagram": "Instagram", "tiktok": "TikTok"}
# dashboard action -> where its message shows ("" = on the account's own card)
SETUP_ACTIONS = {"tg_keys": "telegram", "tg_webcode": "telegram", "tg_forget": "telegram", "tg_phone": "telegram", "tg_code": "telegram",
                 "tg_password": "telegram", "tg_restart": "telegram", "tg_chats": "groups",
                 "acc_add": "accounts", "acc_remove": "accounts", "acc_schedule": "", "tt_finish": "",
                 "ig_token": "", "ig_pick": "", "captions": "captions",
                 "up_key": "accounts", "up_sync": "accounts", "up_forget": "accounts"}


class LogBuffer(logging.Handler):
    """Keeps the last lines of the log for the page."""

    def __init__(self, size: int = 200):
        super().__init__()
        self.lines: deque[str] = deque(maxlen=size)
        self.setFormatter(logging.Formatter("%(asctime)s  %(message)s", "%d %b %H:%M"))

    def emit(self, record: logging.LogRecord) -> None:
        self.lines.append(self.format(record))


# ---- icons (inline SVG, no network needed) -----------------------------------
def _svg(body: str, size: int = 16, fill: bool = False) -> str:
    paint = 'fill="currentColor"' if fill else \
        'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"'
    return (f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" {paint} aria-hidden="true">'
            f'{body}</svg>')


I_PLAY = _svg('<path d="M7 4.8v14.4c0 .8.9 1.3 1.6.9l11.3-7.2c.6-.4.6-1.3 0-1.7L8.6 3.9C7.9 3.5 7 4 7 4.8z"/>',
              fill=True)
I_CLOCK = _svg('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M10 2h4"/>', 15)
I_SKIP = _svg('<path d="M5 5l9 7-9 7z" /><path d="M18 5v14"/>')
I_RETRY = _svg('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>')
I_LINK = _svg('<path d="M7 17L17 7M9 7h8v8"/>')
I_PAUSE = _svg('<rect x="6" y="4.5" width="4" height="15" rx="1.2"/><rect x="14" y="4.5" width="4" height="15" rx="1.2"/>',
               fill=True)
I_CHECK = _svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>')
I_PLUS = _svg('<path d="M12 5v14M5 12h14"/>')
T_HOME = _svg('<circle cx="12" cy="12" r="8.2" stroke-width="3.2"/>', 26)
T_ACCOUNTS = _svg('<circle cx="7.2" cy="7.2" r="3.6"/><circle cx="16.8" cy="7.2" r="3.6"/>'
                  '<circle cx="7.2" cy="16.8" r="3.6"/><circle cx="16.8" cy="16.8" r="3.6"/>', 26, fill=True)
T_SETUP = _svg('<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8'
               'M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3L5.5 5.5"/>', 26)

TABBAR = f"""<nav class="tabbar" aria-label="Sections">
 <a href="#home" data-target="home" class="on">{T_HOME}Home</a>
 <a href="#accounts" data-target="accounts">{T_ACCOUNTS}Accounts</a>
 <a href="#settings" data-target="settings">{T_SETUP}Settings</a>
</nav>"""

CSS = """
:root{--dim:rgba(255,255,255,.62);--faint:rgba(255,255,255,.38);--r:34px;--pad:22px}
*{box-sizing:border-box}
html{background:#000;color:#fff;-webkit-text-size-adjust:100%;scroll-behavior:smooth;color-scheme:dark}
body{margin:0;font:16px/1.35 -apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text","Segoe UI Variable Display","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
 letter-spacing:-.01em;-webkit-font-smoothing:antialiased;padding-bottom:calc(env(safe-area-inset-bottom) + 130px);overflow-x:hidden}
.wrap{max-width:1180px;margin:0 auto;position:relative}
.topfade{position:fixed;inset:0 0 auto;height:calc(env(safe-area-inset-top) + 34px);background:linear-gradient(#000 35%,transparent);z-index:5;pointer-events:none}
header.top{padding:calc(env(safe-area-inset-top) + 20px) var(--pad) 0;display:flex;align-items:flex-end;justify-content:space-between;gap:12px}
.eyebrow{color:var(--faint);font-weight:600;font-size:17px}
h1{margin:2px 0 0;font-size:34px;font-weight:700;letter-spacing:-.025em;line-height:1.05}
.status{padding:10px var(--pad) 0;color:var(--dim);font-size:14px;display:flex;align-items:center;gap:8px}
.dot{width:8px;height:8px;border-radius:50%;background:#30d158;box-shadow:0 0 12px #30d158;flex:none}
.dot.warn{background:#ff9f0a;box-shadow:0 0 12px #ff9f0a}
section{margin-top:26px;scroll-margin-top:30px}
.sec-h{padding:0 var(--pad) 6px}
.sec-h h2{margin:0;font-size:21px;font-weight:650;letter-spacing:-.015em;display:flex;align-items:center;gap:10px}
.sec-h p{margin:3px 0 0;color:var(--dim);font-size:17px}
.count{font-size:13px;font-weight:700;background:rgba(255,255,255,.14);border-radius:999px;padding:2px 8px;color:#fff}
.rail{display:flex;gap:16px;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x mandatory;padding:14px var(--pad) 46px;scroll-padding:0 var(--pad);scrollbar-width:none}
.rail::-webkit-scrollbar{display:none}
.card{position:relative;flex:0 0 min(76vw,300px);aspect-ratio:3/4.15;border-radius:var(--r);overflow:hidden;scroll-snap-align:start;isolation:isolate;background:#151515;
 box-shadow:0 34px 70px -34px rgba(255,255,255,.28),inset 0 0 0 1px rgba(255,255,255,.07);transform:translateZ(0)}
.card.sm{flex-basis:min(58vw,226px);aspect-ratio:3/4;--r:30px}
.art{position:absolute;inset:-14%;z-index:-2;background:var(--g,#222)}
.art img,.art video{width:100%;height:100%;object-fit:cover;display:block;filter:blur(7px) saturate(1.3) brightness(.78)}
.art:not(:has(img,video)){filter:blur(18px) saturate(1.2)}
.card::before,.panel::before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;
 background:radial-gradient(130% 70% at 50% 100%,rgba(0,0,0,.6),transparent 75%),linear-gradient(180deg,rgba(0,0,0,.12),rgba(0,0,0,.05) 35%,rgba(0,0,0,.5))}
.content{filter:drop-shadow(0 1px 12px rgba(0,0,0,.35))}
.card::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;box-shadow:inset 0 1px 0 rgba(255,255,255,.16)}
.content{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;padding:22px}
.center .content{align-items:center;text-align:center;justify-content:flex-end;padding-bottom:30px}
.card h3,.panel h3{margin:0;font-size:29px;font-weight:650;line-height:1.08;letter-spacing:-.02em;
 display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.card.sm h3{font-size:22px;-webkit-line-clamp:2}
.meta{margin:9px 0 0;font-size:15px;font-weight:600;color:rgba(255,255,255,.88);display:flex;align-items:center;gap:6px}
.sub{color:rgba(255,255,255,.72);font-size:18px;font-weight:500;margin:4px 0 0;line-height:1.2}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;justify-content:inherit}
.center .chips{justify-content:center}
.chip{font-size:12.5px;font-weight:600;padding:5px 10px;border-radius:999px;background:rgba(255,255,255,.17);
 -webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);white-space:nowrap}
.chip.live{background:rgba(48,209,88,.32)}
.tag{position:absolute;top:16px;left:16px;z-index:1}
.actions{display:flex;gap:8px;margin-top:22px;flex-wrap:wrap;align-items:center}
.center .actions{justify-content:center}
.pill{appearance:none;border:0;font:inherit;font-size:17px;font-weight:600;color:#fff;letter-spacing:-.01em;
 background:rgba(255,255,255,.2);-webkit-backdrop-filter:blur(22px) saturate(1.7);backdrop-filter:blur(22px) saturate(1.7);
 padding:12px 20px;border-radius:999px;display:inline-flex;align-items:center;gap:8px;cursor:pointer;text-decoration:none;
 box-shadow:inset 0 1px 0 rgba(255,255,255,.2),0 6px 20px rgba(0,0,0,.12);transition:transform .16s ease,background .16s ease,opacity .16s}
.pill:hover{background:rgba(255,255,255,.28)}.pill:active{transform:scale(.95)}
.pill.small{font-size:14.5px;padding:9px 15px}
.pill.dark{background:rgba(0,0,0,.28)}
.pill.solid{background:#fff;color:#000;box-shadow:0 8px 24px rgba(0,0,0,.3)}
.pill[disabled]{opacity:.55;pointer-events:none}
.pill.wait{animation:pulse 1s ease-in-out infinite}
@keyframes pulse{50%{opacity:.45}}
.err{color:#ffd0ca;font-weight:500;font-size:13.5px;line-height:1.3;margin-top:8px;display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.ok{color:#b6f5c6}
form{display:inline;margin:0}
.g-youtube{--g:radial-gradient(55% 45% at 28% 22%,#ff9466,transparent 70%),radial-gradient(70% 60% at 78% 82%,#d0142c,transparent 72%),linear-gradient(160deg,#5a1218,#140507)}
.g-instagram{--g:radial-gradient(55% 45% at 22% 86%,#ffc15e,transparent 70%),radial-gradient(60% 55% at 85% 18%,#8a3ab9,transparent 70%),radial-gradient(50% 50% at 55% 55%,#ee2a7b,transparent 75%),linear-gradient(160deg,#3b1236,#12060f)}
.g-tiktok{--g:radial-gradient(50% 42% at 25% 30%,#25f4ee,transparent 70%),radial-gradient(55% 50% at 80% 75%,#fe2c55,transparent 70%),linear-gradient(160deg,#10202c,#05070a)}
.g-grass{--g:radial-gradient(45% 60% at 30% 35%,#d7f58a,transparent 70%),radial-gradient(70% 60% at 75% 80%,#3f7d20,transparent 70%),linear-gradient(160deg,#25451a,#0a1206)}
.g-dusk{--g:radial-gradient(70% 40% at 50% 10%,#f8cfe4,transparent 70%),radial-gradient(70% 55% at 30% 90%,#23304d,transparent 70%),linear-gradient(180deg,#b7a7dc,#1b2033)}
.g-sea{--g:radial-gradient(60% 50% at 70% 30%,#f2efe9,transparent 65%),radial-gradient(70% 70% at 25% 80%,#1d5b8f,transparent 70%),linear-gradient(170deg,#3c78a8,#0c1d2e)}
.panel{margin:14px var(--pad) 0;border-radius:var(--r);position:relative;overflow:hidden;isolation:isolate;padding:24px;
 box-shadow:0 34px 70px -34px rgba(255,255,255,.25),inset 0 0 0 1px rgba(255,255,255,.07)}
.panel .row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:18px}
.field{width:100%;font:inherit;font-size:16px;color:#fff;background:rgba(0,0,0,.28);border:1px solid rgba(255,255,255,.16);border-radius:20px;padding:13px 16px;
 -webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);resize:vertical;min-height:52px}
.field::placeholder{color:rgba(255,255,255,.55)}
.field:focus{outline:2px solid rgba(255,255,255,.5);outline-offset:1px}
.vh{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
#vname{font-size:14px;color:rgba(255,255,255,.8);overflow-wrap:anywhere}
.logpre{margin:0 0 16px;font:12.5px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:rgba(255,255,255,.75);white-space:pre-wrap;max-height:340px;overflow:auto}
.steps{display:flex;gap:6px;padding:14px var(--pad) 0}
.steps span{height:5px;flex:1;max-width:80px;border-radius:9px;background:rgba(255,255,255,.18)}
.steps span.on{background:#fff}
.panel.big{padding:26px 24px 28px;max-width:720px}
.panel.big>.sub{font-size:19px;margin:0 0 4px}
.panel.big .field{font-size:18px}
.picker{margin-top:14px}
.pf-btns{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.pf{position:relative;overflow:hidden;isolation:isolate;border-radius:24px;padding:26px 8px;text-align:center;font-weight:700;font-size:16px;cursor:pointer;
 box-shadow:inset 0 0 0 1px rgba(255,255,255,.16);transition:transform .15s,box-shadow .15s}
.pf .art{filter:blur(14px) saturate(1.2) brightness(.8)}
.pf:active{transform:scale(.96)}
.pf-form{display:none;margin-top:6px}
#pf-youtube:checked~.pf-btns [for=pf-youtube],#pf-instagram:checked~.pf-btns [for=pf-instagram],#pf-tiktok:checked~.pf-btns [for=pf-tiktok]{box-shadow:inset 0 0 0 3px #fff}
#pf-youtube:checked~[data-pf=youtube],#pf-instagram:checked~[data-pf=instagram],#pf-tiktok:checked~[data-pf=tiktok]{display:block}
.foot{color:var(--faint);font-size:13px;padding:18px var(--pad) 0}
.card.acc{aspect-ratio:auto;min-height:410px}
.card.acc .content{position:relative;inset:auto;min-height:410px;padding-top:64px}
.panel h3{font-size:26px}
.panel>.sub{margin-bottom:6px}
.stack{display:block;margin-top:14px}
.grid{display:grid;gap:12px;grid-template-columns:1fr;margin-top:6px}
@media (min-width:700px){.grid{grid-template-columns:1fr 1fr}}
.lab{display:flex;flex-direction:column;gap:6px;font-size:13.5px;font-weight:600;color:rgba(255,255,255,.82)}
select.field{appearance:none;background-image:linear-gradient(45deg,transparent 50%,#fff 50%),linear-gradient(135deg,#fff 50%,transparent 50%);
 background-position:calc(100% - 20px) 50%,calc(100% - 15px) 50%;background-size:5px 5px;background-repeat:no-repeat;padding-right:36px}
select.field option{background:#222;color:#fff}
input[type=file].field{padding:10px 12px}
input[type=file].field::file-selector-button{font:inherit;font-weight:600;border:0;border-radius:999px;padding:6px 12px;margin-right:10px;background:rgba(255,255,255,.2);color:#fff}
.how{margin:12px 0 4px;padding-left:20px;font-size:14.5px;line-height:1.5;color:rgba(255,255,255,.86)}
.how li{margin:3px 0}.how a,.hint a{color:#fff}
.hint{font-size:14px;color:rgba(255,255,255,.78);margin:10px 0 0}
.note{margin:12px 0 0;font-size:14px;padding:10px 14px;border-radius:16px;background:rgba(0,0,0,.3);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}
details.more{margin-top:12px;border-radius:22px;background:rgba(0,0,0,.24);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);padding:2px 16px}
details.more>summary{cursor:pointer;padding:12px 0;font-weight:650;font-size:17px;list-style:none;display:flex;justify-content:space-between}
details.more>summary::after{content:"+";font-size:20px;opacity:.7}details.more[open]>summary::after{content:"–"}
details.more>summary::-webkit-details-marker{display:none}
details.more .stack{margin:0 0 16px}
.picks{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;max-height:340px;overflow:auto;padding:2px}
.pick input,.toggle input{position:absolute;opacity:0;pointer-events:none}
.pick span{display:inline-flex;flex-direction:column;padding:9px 14px;border-radius:18px;background:rgba(0,0,0,.28);cursor:pointer;
 font-weight:600;font-size:14.5px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.14);transition:background .15s}
.pick small{font-weight:500;font-size:11.5px;opacity:.7}
.pick input:checked+span{background:#fff;color:#000}
.pick input:focus-visible+span,.toggle input:focus-visible+span{outline:2px solid #fff;outline-offset:2px}
.toggle{display:flex;align-items:center;gap:12px;margin-top:12px;cursor:pointer;font-size:15px;font-weight:500;position:relative}
.toggle span::before{content:"";flex:none;width:44px;height:26px;border-radius:99px;background:rgba(0,0,0,.35);box-shadow:inset 0 0 0 1px rgba(255,255,255,.2);
 display:inline-block;vertical-align:middle;margin-right:12px;transition:background .2s;background-image:radial-gradient(circle at 13px 50%,#fff 9px,transparent 10px)}
.toggle input:checked+span::before{background-color:#30d158;background-image:radial-gradient(circle at 31px 50%,#fff 9px,transparent 10px)}
nav.tabbar{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 14px);transform:translateX(-50%);display:flex;gap:2px;padding:6px;border-radius:999px;
 background:rgba(58,58,60,.62);-webkit-backdrop-filter:blur(26px) saturate(1.8);backdrop-filter:blur(26px) saturate(1.8);
 box-shadow:0 14px 44px rgba(0,0,0,.7),inset 0 1px 0 rgba(255,255,255,.14),inset 0 0 0 1px rgba(255,255,255,.06);z-index:10}
nav.tabbar a{display:flex;flex-direction:column;align-items:center;gap:5px;min-width:74px;padding:9px 10px 8px;border-radius:999px;color:#fff;text-decoration:none;font-size:12.5px;font-weight:600;transition:background .2s}
nav.tabbar a.on{background:rgba(0,0,0,.78)}
@media (min-width:900px){:root{--pad:40px}h1{font-size:40px}.card{flex-basis:300px}}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}.pill,.pill.wait{transition:none;animation:none}}
"""

JS = """
const $=s=>document.querySelector(s), live=$('#live');
let busy=false, thumbBlob=null;
async function refresh(){
  if(busy||document.hidden) return;
  if(document.activeElement&&document.activeElement.matches('textarea,input,select')) return;
  const dirty=[...live.querySelectorAll('input,textarea,select')].some(el=>el.type!=='hidden'&&(
    el.type==='file'?el.files.length:(el.type==='checkbox'||el.type==='radio')?el.checked!==el.defaultChecked:
    el.tagName==='SELECT'?el.selectedIndex!==Math.max(0,[...el.options].findIndex(o=>o.defaultSelected)):
    el.value!==el.defaultValue));
  if(dirty) return;                                           // don't wipe what someone is typing
  const keep={}; live.querySelectorAll('.rail[data-key]').forEach(r=>keep[r.dataset.key]=r.scrollLeft);
  const open=[...live.querySelectorAll('details')].map((d,i)=>d.open);
  try{const r=await fetch('/?partial=1',{cache:'no-store'}); if(!r.ok) return; live.innerHTML=await r.text();}catch(e){return}
  live.querySelectorAll('.rail[data-key]').forEach(r=>{if(keep[r.dataset.key]) r.scrollLeft=keep[r.dataset.key]});
  live.querySelectorAll('details').forEach((d,i)=>{if(open[i]) d.open=true});
  fillTz(); onScroll();
}
setInterval(refresh,15000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden) refresh()});
document.addEventListener('submit',async e=>{
  const f=e.target; e.preventDefault(); busy=true;
  const fd=new FormData(f); if(f.id==='addform'&&thumbBlob) fd.append('thumb',thumbBlob,'thumb.jpg');
  f.querySelectorAll('button').forEach(b=>{b.disabled=true;b.classList.add('wait')});
  try{const r=await fetch(f.action,{method:'POST',body:fd});
      if(f.action.endsWith('/quit')){document.body.innerHTML='<p class="foot" style="padding:60px 24px;font-size:18px">'
        +'ReelRelay has stopped. You can close this window.</p>';return}
      if(!r.ok) alert((await r.text()).replace(/<[^>]+>/g,'').trim());}
  catch(err){alert('Could not reach ReelRelay. Is it still running?')}
  busy=false; thumbBlob=null;
  live.querySelectorAll('form').forEach(x=>x.reset());   // submitted: allow the page to update
  refresh();
});
document.addEventListener('change',e=>{
  if(!e.target.matches('#vfile')) return;
  const file=e.target.files[0]; if(!file) return;
  $('#vname').textContent=file.name;
  const v=document.createElement('video'); v.muted=true; v.playsInline=true; v.loop=true; v.preload='auto';
  v.src=URL.createObjectURL(file);
  v.addEventListener('loadeddata',()=>{v.currentTime=Math.min(1,(v.duration||3)/3)},{once:true});
  v.addEventListener('seeked',()=>{
    const s=360/Math.max(v.videoWidth,v.videoHeight,1), c=document.createElement('canvas');
    c.width=Math.round(v.videoWidth*s); c.height=Math.round(v.videoHeight*s);
    c.getContext('2d').drawImage(v,0,0,c.width,c.height); c.toBlob(b=>{thumbBlob=b},'image/jpeg',.82);
  },{once:true});
});
function fillTz(){try{const z=Intl.DateTimeFormat().resolvedOptions().timeZone;
  document.querySelectorAll('input[name=tz]').forEach(i=>i.value=z)}catch(e){}}
fillTz();
function onScroll(){
  const tabs=[...document.querySelectorAll('nav.tabbar a')]; if(!tabs.length) return;
  let cur=tabs[0].dataset.target;
  for(const t of tabs){const s=document.getElementById(t.dataset.target); if(s&&s.getBoundingClientRect().top<innerHeight*.42) cur=t.dataset.target}
  if(innerHeight+scrollY>=document.body.scrollHeight-4) cur=tabs[tabs.length-1].dataset.target;
  tabs.forEach(t=>t.classList.toggle('on',t.dataset.target===cur));
}
addEventListener('scroll',onScroll,{passive:true}); onScroll();
"""


def make_handler(relay: Relay, logs: LogBuffer, csrf: str):
    wizard = Wizard(relay)

    def tzone():
        return relay.cfg.timezone

    def esc(x: object) -> str:
        return html.escape("" if x is None else str(x))

    def when(ts: str | None, past: bool = False) -> str:
        if not ts:
            return ""
        dt = datetime.fromisoformat(ts).astimezone(tzone())
        now = utcnow().astimezone(tzone())
        if not past and dt <= now + timedelta(minutes=1):
            return "Any moment"
        hm = dt.strftime("%H:%M")
        if dt.date() == now.date():
            return f"Today {hm}"
        if dt.date() == (now + timedelta(days=1)).date():
            return f"Tomorrow {hm}"
        if dt.date() == (now - timedelta(days=1)).date():
            return f"Yesterday {hm}"
        return dt.strftime("%a %d %b, ") + hm

    def title_of(row) -> str:
        text = clean_text(row["caption"] or "")
        first = next((ln.strip() for ln in text.splitlines() if ln.strip()), "")
        if len(first) > 70:
            first = first[:68].rstrip() + "…"
        return first or row["chat_title"] or "Untitled video"

    def duration(row) -> str:
        d = row["duration"]
        if not d:
            return ""
        d = int(round(d))
        return f"{d // 60}:{d % 60:02d}"

    def art(row, fallback: str) -> tuple[str, str]:
        """(card class, art html): the video's own frame if we have one, else a soft gradient."""
        tp = row["thumb_path"]
        if tp and Path(tp).is_file():
            return "", f'<div class="art"><img src="/thumb/{row["video_id"]}" alt="" loading="lazy" decoding="async"></div>'
        return fallback, '<div class="art"></div>'

    def button(action: str, label: str, icon: str = "", cls: str = "", **fields: object) -> str:
        hidden = "".join(f'<input type="hidden" name="{esc(k)}" value="{esc(v)}">' for k, v in fields.items())
        return (f'<form method="post" action="/{action}"><input type="hidden" name="csrf" value="{csrf}">'
                f'{hidden}<button class="pill {cls}">{icon}{esc(label)}</button></form>')

    def section(sid: str, title: str, sub: str, body: str, count: int | None = None) -> str:
        badge = f' <span class="count">{count}</span>' if count else ""
        return (f'<section id="{sid}"><div class="sec-h"><h2>{esc(title)}{badge}</h2><p>{esc(sub)}</p></div>'
                f'{body}</section>')

    def rail(key: str, cards: list[str]) -> str:
        return f'<div class="rail" data-key="{key}">{"".join(cards)}</div>'

    def field(name: str, label: str, value: str = "", kind: str = "text", ph: str = "",
              extra: str = "") -> str:
        return (f'<label class="lab">{esc(label)}<input class="field" type="{kind}" name="{name}" '
                f'value="{esc(value)}" placeholder="{esc(ph)}" {extra}></label>')

    def form(action: str, inner: str, submit: str, icon: str = "", cls: str = "solid",
             multipart: bool = False, **hidden: object) -> str:
        enc = ' enctype="multipart/form-data"' if multipart else ""
        hid = "".join(f'<input type="hidden" name="{esc(k)}" value="{esc(v)}">' for k, v in hidden.items())
        return (f'<form method="post" action="/{action}"{enc} class="stack">'
                f'<input type="hidden" name="csrf" value="{csrf}">{hid}{inner}'
                f'<div class="row"><button class="pill {cls}">{icon}{esc(submit)}</button></div></form>')

    def schedule_fields(a=None) -> str:
        sc = a.schedule if a else None
        mode = sc.mode if sc else "immediate"
        opts = "".join(f'<option value="{v}"{" selected" if v == mode else ""}>{t}</option>' for v, t in
                       [("immediate", "As soon as it arrives"), ("slots", "At set times each day"),
                        ("interval", "Spaced out (every few hours)")])
        times = ", ".join(sc.times) if sc and sc.times else "09:00, 14:00, 20:00"
        hours = f"{sc.minutes / 60:g}" if sc and sc.minutes else "3"
        mpd = str(sc.max_per_day) if sc and sc.max_per_day else ""
        return (f'<div class="grid"><label class="lab">When to post<select class="field" name="mode">{opts}</select></label>'
                + field("times", "Times (for set times)", times, ph="09:00, 18:00")
                + field("hours", "Hours apart (for spaced out)", hours, "number", extra='min="0.25" step="0.25"')
                + field("max_per_day", "Max posts per day (optional)", mpd, "number", ph="no limit", extra='min="1"')
                + "</div>")

    def note_html(key: str) -> str:
        msg = wizard.take(key)
        if not msg:
            return ""
        return f'<div class="{"ok" if msg[0] else "err"} note">{esc(msg[1])}</div>'

    def how(items: list[str]) -> str:
        return '<ol class="how">' + "".join(f"<li>{i}</li>" for i in items) + "</ol>"

    def sched_text(a) -> str:
        sc = a.schedule
        text = {"immediate": "Posts as soon as a video arrives", "slots": "Posts at " + ", ".join(sc.times),
                "interval": f"Every {sc.minutes / 60:g} hours" if sc.minutes >= 60 else f"Every {sc.minutes} min"}[sc.mode]
        return text + (f" · max {sc.max_per_day}/day" if sc.max_per_day else "")

    def is_connected(a) -> bool:
        try:
            return wizard.connected(a.name)
        except Exception:
            return False

    def connect_ui(a) -> tuple[list[str], str]:
        """The buttons and form that sign an account in."""
        q = urllib.parse.quote(a.name)
        if a.platform == "youtube":
            return ([f'<a class="pill solid" href="/connect/youtube?account={q}">{I_PLAY}Sign in with Google</a>'],
                    '<p class="hint">Pick your channel, then allow access. You come back here by yourself.</p>')
        if a.platform == "tiktok":
            extra = ""
            if a.name in wizard.tiktok_states:
                extra = form("tt_finish", '<label class="lab">TikTok opened your redirect page. Copy that page\'s '
                             'address and paste it here<textarea class="field" name="pasted" rows="2" '
                             'placeholder="https://…?code=…"></textarea></label>', "Finish", I_CHECK,
                             "solid", account=a.name)
            return ([f'<a class="pill solid" target="_blank" rel="noopener" href="/connect/tiktok?account={q}">'
                     f'{I_PLAY}Sign in with TikTok</a>'], extra)
        choices = wizard.ig_choices.get(a.name)
        if choices:
            return ([], '<p class="hint">Which Instagram account should this post to?</p><div class="actions">' + "".join(
                button("ig_pick", f"@{ch['username']}", "", "small", account=a.name, ig=ch["id"],
                       username=ch["username"] or "") for ch in choices) + "</div>")
        return ([], form("ig_token", '<label class="lab">Paste a new access token from Graph API Explorer'
                         '<textarea class="field" name="token" rows="2"></textarea></label>',
                         "Connect", I_CHECK, "solid", account=a.name))

    def account_card(a, c: dict) -> str:
        connected = is_connected(a)
        stats = (f'{c.get("done", 0)} posted · {c.get("pending", 0) + c.get("posting", 0)} waiting'
                 + (f' · {c["failed"]} failed' if c.get("failed") else ""))
        tag = "Turned off in config" if not a.enabled else stats if connected else "Not signed in"
        acts, extra = ([button("check", "Test", I_CHECK, "small", account=a.name)], "") if connected else connect_ui(a)
        if a.source == "app":
            extra += (f'<details class="more"><summary>Change when it posts</summary>'
                      f'{form("acc_schedule", schedule_fields(a), "Save", "", "small", account=a.name)}'
                      f'</details>')
            acts.append(button("acc_remove", "Remove", "", "small dark", account=a.name))
        return (f'<article class="card acc g-{a.platform}"><div class="art"></div>'
                f'<span class="chip tag">{esc(tag)}</span><div class="content">'
                f'<h3>{esc(PLATFORM[a.platform])}</h3>'
                f'{"" if a.name == PLATFORM[a.platform] else "<p class=sub>" + esc(a.name) + "</p>"}'
                f'{"<p class=hint>Through Upload-Post" + (" · " + esc(a.options.get("handle")) if a.options.get("handle") else "") + "</p>" if a.options.get("via") == "uploadpost" else ""}'
                f'<p class="meta">{I_CLOCK}{esc(sched_text(a))}</p>{note_html(a.name)}{extra}'
                f'<div class="actions">{"".join(acts)}</div></div></article>')

    def options(inner: str) -> str:
        return f'<details class="more"><summary>Options (you can skip this)</summary><div class="stack">{inner}</div></details>'

    def platform_picker() -> str:
        """Three big buttons; only the chosen platform's short form shows."""
        yt = form("acc_add", how([
            'Open <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener">Google Cloud</a>, make a project, then search <b>YouTube Data API v3</b> and press <b>Enable</b>.',
            'Open <b>Google Auth Platform</b>, press <b>Get started</b>, pick <b>External</b>, and add your own Gmail under <b>Audience → Test users</b>.',
            'Go to <b>Clients → Create client → Desktop app</b>, then <b>Download JSON</b>.',
            'Choose that file below.'])
            + '<label class="lab">The file you downloaded<input class="field" type="file" name="client_secret" accept=".json,application/json"></label>'
            + options('<div class="grid">' + field("name", "Name", "YouTube")
                      + '<label class="lab">Who can see the videos<select class="field" name="privacy"><option value="public">Public</option><option value="unlisted">Unlisted</option><option value="private">Private</option></select></label></div>'
                      + schedule_fields()),
            "Next", I_PLAY, multipart=True, platform="youtube")
        ig = form("acc_add", how([
            'In the Instagram app: <b>Settings → Account type</b> → switch to <b>Professional</b>, and link a <b>Facebook Page</b>.',
            'On <a href="https://developers.facebook.com/apps/creation/" target="_blank" rel="noopener">Meta for Developers</a>, create a <b>Business</b> app with the <b>Instagram</b> product. Copy its <b>App ID</b> and <b>App secret</b> (App settings → Basic).',
            'In <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noopener">Graph API Explorer</a>, pick your app, tick <b>instagram_basic, instagram_content_publish, pages_show_list, pages_read_engagement, business_management</b>, and press <b>Generate Access Token</b>.'])
            + '<div class="grid">' + field("app_id", "App ID", extra='autocomplete="off"')
            + field("app_secret", "App secret", kind="password", extra='autocomplete="off"') + "</div>"
            + '<label class="lab" style="margin-top:12px">Access token<textarea class="field" name="token" rows="2"></textarea></label>'
            + options(field("name", "Name", "Instagram") + schedule_fields()),
            "Connect", I_CHECK, platform="instagram")
        tt = form("acc_add", how([
            'On <a href="https://developers.tiktok.com/apps/" target="_blank" rel="noopener">TikTok for Developers</a>, create an app and add <b>Login Kit</b> and <b>Content Posting API</b> (with Direct Post).',
            'In Login Kit, add a <b>Redirect URI</b>: any https page you own, like your website.',
            'Copy the <b>Client key</b> and <b>Client secret</b> below. Note: posts stay private until TikTok reviews your app.'])
            + '<div class="grid">' + field("client_key", "Client key", extra='autocomplete="off"')
            + field("client_secret", "Client secret", kind="password", extra='autocomplete="off"')
            + field("redirect_uri", "Redirect URI", ph="https://yourwebsite.com/") + "</div>"
            + options(field("name", "Name", "TikTok") + schedule_fields()),
            "Next", I_PLAY, platform="tiktok")
        radios = "".join(f'<input class="vh" type="radio" name="pf" id="pf-{p}" value="{p}">' for p in PLATFORM)
        btns = "".join(f'<label class="pf g-{p}" for="pf-{p}"><span class="art"></span>{t}</label>'
                       for p, t in PLATFORM.items())
        forms = "".join(f'<div class="pf-form" data-pf="{p}">{f}</div>'
                        for p, f in (("youtube", yt), ("instagram", ig), ("tiktok", tt)))
        return f'<div class="picker">{radios}<div class="pf-btns">{btns}</div>{forms}</div>'

    def easy_way() -> str:
        """Upload-Post: paste one key, then sign in to the platforms on their page."""
        if not wizard.uploadpost_ready():
            return (how([
                'Make an account at <a href="https://app.upload-post.com/" target="_blank" rel="noopener">Upload-Post</a>.',
                'Open <a href="https://app.upload-post.com/api-keys" target="_blank" rel="noopener">API Keys</a>, create a key and copy it.',
                'Paste it below.'])
                + '<p class="hint">Free plan: 10 videos a month, YouTube and Instagram only. For TikTok and '
                  'unlimited videos, their Basic plan is $24 a month. You pay Upload-Post, not ReelRelay.</p>'
                + form("up_key", field("key", "Upload-Post API key", kind="password",
                                       extra='autocomplete="off" spellcheck="false"'), "Next", I_PLAY))
        linked_now = [a for a in relay.cfg.accounts if a.options.get("via") == "uploadpost"]
        names = ", ".join(PLATFORM[a.platform] for a in linked_now)
        lead = (f'<p class="hint">Connected: <b>{esc(names)}</b>. Add more the same way.</p>' if linked_now else
                '<p class="hint">Now sign in to YouTube, Instagram and/or TikTok on Upload-Post\'s page. '
                'It brings you back here when you are done.</p>')
        return (lead + '<div class="actions">'
                f'<a class="pill solid" href="/connect/uploadpost">{I_PLAY}Sign in to your accounts</a>'
                + button("up_sync", "I've signed in", I_CHECK, "small")
                + button("up_forget", "Use another key", "", "small dark") + "</div>")

    def where_to_post() -> str:
        return (easy_way()
                + '<details class="more"><summary>Or: your own developer apps (free, more steps)</summary>'
                + platform_picker() + "</details>")

    def group_picker() -> str:
        chosen = {int(c) for c in relay.cfg.telegram.chats if str(c).lstrip("-").isdigit()}
        picks = "".join(
            f'<label class="pick"><input type="checkbox" name="chat" value="{d["id"]}"'
            f'{" checked" if d["id"] in chosen else ""}><span>{esc(d["name"])}'
            f'<small>{esc(d["kind"])}{" · " + format(d["videos"], ",") + " videos" if d.get("videos") else ""}'
            f'</small></span></label>' for d in wizard.dialogs())
        if not picks:
            picks = '<p class="hint">No groups or channels found on this Telegram account yet.</p>'
        return note_html("groups") + form("tg_chats", f'<div class="picks">{picks}</div>', "Save", I_CHECK)

    def telegram_step() -> str:
        stage = wizard.tg_stage
        code_extra = 'inputmode="text" autocomplete="one-time-code" autocapitalize="off" spellcheck="false"'
        if stage == "web_code":
            return ('<p class="hint">Open your Telegram app: the chat named <b>Telegram</b> has a code for '
                    f'{esc(wizard.tg_phone)}. Type it here. (There is one more code after this.)</p>'
                    + form("tg_webcode", '<input type="hidden" name="tz" value="">'
                           + field("code", "Code", ph="for example aBcD3fGh1jK", extra=code_extra),
                           "Next", I_PLAY)
                    + '<div class="actions">' + button("tg_restart", "Wrong number", "", "small dark") + "</div>")
        if stage == "code":
            return ('<p class="hint">Telegram sent one more code to the chat named <b>Telegram</b> '
                    f'for {esc(wizard.tg_phone)}.</p>'
                    + form("tg_code", field("code", "Code", ph="12345",
                                            extra='inputmode="numeric" autocomplete="one-time-code"'),
                           "Log in", I_CHECK)
                    + '<div class="actions">' + button("tg_restart", "Wrong number", "", "small dark") + "</div>")
        if stage == "password":
            hint = f" (hint: {esc(wizard.tg_hint)})" if wizard.tg_hint else ""
            return (f'<p class="hint">Your account has a Telegram password{hint}.</p>'
                    + form("tg_password", field("password", "Telegram password", kind="password"),
                           "Log in", I_CHECK))
        if relay.cfg.telegram_ready and relay.telegram_authorized is None:
            if "problem" in relay.telegram_status:
                return (f'<p class="hint">Can\'t reach Telegram right now ({esc(relay.telegram_status)}). '
                        'Check the internet connection; it keeps trying by itself.</p>'
                        + '<div class="actions">' + button("tg_forget", "Start over", "", "small dark") + "</div>")
            return '<p class="hint">Connecting to Telegram… one moment.</p>'
        manual = "" if relay.cfg.telegram_ready else (
            '<details class="more"><summary>I already have an api_id and api_hash</summary>'
            + form("tg_keys", '<input type="hidden" name="tz" value="">'
                   '<div class="grid">' + field("api_id", "api_id", ph="1234567",
                                                extra='inputmode="numeric" autocomplete="off"')
                   + field("api_hash", "api_hash", ph="32 letters and numbers", extra='autocomplete="off"')
                   + "</div>", "Save", I_CHECK) + "</details>")
        return ('<p class="hint">The number of the Telegram account that is in the groups.</p>'
                + form("tg_phone", field("phone", "Phone number", wizard.tg_phone, ph="+20 100 123 4567",
                                         kind="tel", extra='autocomplete="tel"'), "Send me a code", I_PLAY)
                + manual)

    def setup_flow() -> str:
        """Before everything works: one step on screen at a time, nothing else."""
        st = wizard.steps()
        pending = [a for a in relay.cfg.accounts if a.enabled and not is_connected(a)]
        if not (st["keys"] and st["login"]):
            n, title, sub, body, key, mood = (1, "Connect Telegram", "So ReelRelay can see new videos in your groups.",
                                              telegram_step(), "telegram", "g-sea")
        elif not st["groups"]:
            n, title, sub, body, key, mood = (2, "Pick your groups", "Tick the groups that post the videos. The ones with the most videos are first.",
                                              group_picker(), "", "g-dusk")
        elif pending:
            a = pending[0]
            acts, extra = connect_ui(a)
            remove = button("acc_remove", "Start over", "", "small dark", account=a.name) if a.source == "app" else ""
            n, title, sub, body, key, mood = (
                3, f"Sign in to {PLATFORM[a.platform]}", "Last step.",
                note_html(a.name) + extra + f'<div class="actions">{"".join(acts)}{remove}</div>',
                "accounts", f"g-{a.platform}")
        else:
            n, title, sub, body, key, mood = (3, "Where should videos go?",
                                              "The easy way: one key from Upload-Post, then sign in.",
                                              where_to_post(), "accounts", "g-grass")
        dots = "".join(f'<span class="{"on" if i <= n else ""}"></span>' for i in (1, 2, 3))
        return (f'<header class="top" id="home"><div><div class="eyebrow">ReelRelay · Step {n} of 3</div>'
                f'<h1>{esc(title)}</h1></div></header><div class="steps">{dots}</div>'
                f'<section id="setup"><div class="panel big {mood}"><div class="art"></div>'
                f'<p class="sub">{esc(sub)}</p>{note_html(key) if key else ""}{body}</div></section>'
                f'<p class="foot">Do this once. After that, ReelRelay works by itself.</p>'
                + (f'<div class="actions" style="margin:14px var(--pad)">'
                   f'{button("quit", "Quit ReelRelay", "", "small dark")}</div>' if QUIT_HOOK else ""))

    def settings_section() -> str:
        cap = relay.cfg.captions
        tags = " ".join(cap.get("hashtags") or [])

        def check(name: str, label: str, default: bool) -> str:
            on = cap.get(name, default)
            return (f'<label class="toggle"><input type="checkbox" name="{name}"{" checked" if on else ""}>'
                    f'<span>{esc(label)}</span></label>')
        captions = note_html("captions") + form(
            "captions", field("hashtags", "Hashtags to add to every post", tags, ph="#reels #viral")
            + check("strip_links", "Remove links", True)
            + check("strip_mentions", "Remove @usernames", True)
            + check("ignore_source_text", "Only use my hashtags (ignore the Telegram text)", False),
            "Save", I_CHECK)
        add_video = f"""
<form id="addform" method="post" action="/upload" enctype="multipart/form-data" class="stack">
<input type="hidden" name="csrf" value="{csrf}">
 <div class="row"><label class="pill" for="vfile">{I_PLUS}Choose video</label>
  <input class="vh" id="vfile" type="file" name="video" accept="video/*" required><span id="vname"></span></div>
 <div class="row"><textarea class="field" name="caption" rows="2" placeholder="Caption (optional)"></textarea></div>
 <div class="row"><button class="pill solid">{I_PLAY}Add to queue</button></div></form>"""
        log_lines = esc("\n".join(reversed(logs.lines))) or "Nothing yet."
        tg = (f'<p class="hint">{esc(relay.telegram_status)}.</p>'
              + '<div class="actions">' + button("tg_forget", "Log out of Telegram", "", "small dark") + "</div>")

        def item(title: str, body: str, key: str = "") -> str:
            return f'<details class="more" data-key="{key}"><summary>{esc(title)}</summary>{body}</details>'
        return section("settings", "Settings", "Everything else, tucked away.",
                       '<div class="panel g-dusk" id="addpanel"><div class="art"></div>'
                       + note_html("accounts")
                       + item("Add another account", where_to_post())
                       + item("Telegram groups to watch", group_picker())
                       + item("Captions", captions)
                       + item("Post a video from this device", add_video)
                       + item("Telegram", tg)
                       + item("Activity log", f'<pre class="logpre">{log_lines}</pre>')
                       + (item("Quit ReelRelay", '<p class="hint">Closing the window keeps ReelRelay posting in the '
                               'background. Quit stops it until you open it again.</p><div class="actions">'
                               + button("quit", "Quit ReelRelay", "", "small dark") + "</div>")
                          if QUIT_HOOK else "")
                       + f'<p class="hint">Times are {esc(tzone().key)}.</p></div>')

    def live() -> str:
        rows = relay.db.list_posts(limit=600)
        by_video: dict[int, list] = {}
        for r in rows:
            by_video.setdefault(r["video_id"], []).append(r)
        moods = ["g-dusk", "g-grass", "g-sea"]

        # --- up next: one card per video still waiting for at least one account
        waiting = []
        for vid, group in by_video.items():
            open_ = [r for r in group if r["status"] in ("pending", "posting")]
            if open_:
                waiting.append((min(r["scheduled_for"] for r in open_), vid, group, open_))
        waiting.sort()
        next_cards = []
        for nxt, vid, group, open_ in waiting[:40]:
            head = group[0]
            cls, art_html = art(head, moods[vid % len(moods)])
            posting = any(r["status"] == "posting" for r in open_)
            chips = "".join(
                f'<span class="chip{" live" if r["status"] == "posting" else ""}">'
                f'{esc(PLATFORM.get(r["platform"], r["platform"]))}'
                f'{" · posting" if r["status"] == "posting" else " · " + esc(datetime.fromisoformat(r["scheduled_for"]).astimezone(tzone()).strftime("%H:%M"))}'
                f'</span>' for r in sorted(open_, key=lambda r: r["scheduled_for"]))
            dur = duration(head)
            actions = "" if posting else (
                button("postnow_video", "Post now", I_PLAY, video=vid) +
                button("skip_video", "Skip", "", "dark small", video=vid))
            next_cards.append(
                f'<article class="card center {cls}">{art_html}<div class="content">'
                f'<h3>{esc(title_of(head))}</h3>'
                f'<p class="meta">{I_CLOCK}{"Posting now…" if posting else esc(when(nxt))}'
                f'{" · " + dur if dur else ""}</p><div class="chips">{chips}</div>'
                f'<div class="actions">{actions}</div></div></article>')
        if not next_cards:
            next_cards.append(
                '<article class="card center g-dusk"><div class="art"></div><div class="content">'
                '<h3>All caught up</h3><p class="sub">New videos from your Telegram groups land here.</p>'
                '</div></article>')

        # --- needs attention: failed posts
        failed = [r for r in rows if r["status"] == "failed"][:30]
        fail_cards = []
        for r in failed:
            cls, art_html = art(r, "g-" + r["platform"])
            fail_cards.append(
                f'<article class="card sm {cls}">{art_html}'
                f'<span class="chip tag">{esc(PLATFORM.get(r["platform"]))} · {esc(r["account"])}</span>'
                f'<div class="content"><h3>{esc(title_of(r))}</h3><div class="err">{esc(r["error"])}</div>'
                f'<div class="actions">{button("retry", "Try again", I_RETRY, "small", id=r["id"])}</div>'
                f'</div></article>')

        # --- accounts
        counts: dict[str, dict[str, int]] = {}
        for c in relay.db.counts():
            counts.setdefault(c["account"], {})[c["status"]] = c["n"]
        acc_cards = [account_card(a, counts.get(a.name, {})) for a in relay.cfg.accounts]
        if not acc_cards:
            acc_cards.append('<article class="card g-grass"><div class="art"></div><div class="content">'
                             '<h3>No accounts yet</h3><p class="sub">Add YouTube, Instagram or TikTok.</p>'
                             f'<div class="actions"><a class="pill" href="#settings">{I_PLUS}Add one</a></div>'
                             '</div></article>')

        # --- recently posted: one card per video, a link pill per platform
        posted = []
        for vid, group in by_video.items():
            done = [r for r in group if r["status"] == "done"]
            if done:
                posted.append((max(r["posted_at"] or "" for r in done), vid, group, done))
        posted.sort(reverse=True)
        post_cards = []
        for last, vid, group, done in posted[:16]:
            head = group[0]
            cls, art_html = art(head, moods[vid % len(moods)])
            links = "".join(
                (f'<a class="pill small" href="{esc(r["url"])}" target="_blank" rel="noopener">'
                 f'{esc(PLATFORM.get(r["platform"]))}{I_LINK}</a>') if r["url"] else
                f'<span class="chip">{esc(PLATFORM.get(r["platform"]))}{" · " + esc(r["note"]) if r["note"] else " ✓"}</span>'
                for r in done)
            post_cards.append(
                f'<article class="card sm {cls}">{art_html}<div class="content">'
                f'<h3>{esc(title_of(head))}</h3><p class="meta">{esc(when(last, past=True))}</p>'
                f'<div class="actions" style="margin-top:14px">{links}</div></div></article>')

        paused = relay.paused.is_set()
        tg = relay.telegram_status
        tg_ok = tg.startswith("watching")
        n_groups = len(relay.cfg.telegram.chats)
        if paused:
            status = "Paused. Nothing is posted until you press Resume."
        elif tg_ok:
            status = f"On. Watching {n_groups} group{'s' if n_groups != 1 else ''} for new videos."
        else:
            status = f"Telegram {tg}."
        header = (
            f'<header class="top" id="home"><div><div class="eyebrow">ReelRelay</div><h1>Up next</h1></div>'
            f'{button("resume", "Resume", I_PLAY, "small solid") if paused else button("pause", "Pause", I_PAUSE, "small")}'
            f'</header><div class="status"><span class="dot{"" if tg_ok and not paused else " warn"}"></span>'
            f'<span>{esc(status)}</span></div>')

        parts = [header, rail("next", next_cards)]
        if fail_cards:
            parts.append(section("attention", "Didn't post", "Usually a sign-in ran out. Fix it, then try again.",
                                 '<div class="actions" style="margin:12px var(--pad) 0">'
                                 + button("retryall", "Try all again", I_RETRY, "small") + "</div>"
                                 + rail("failed", fail_cards), len(fail_cards)))
        if post_cards:
            parts.append(section("posted", "Posted", "Tap a platform to see the post.",
                                 rail("posted", post_cards)))
        parts.append(section("accounts", "Your accounts", "Every new video goes to each of these.",
                             rail("accounts", acc_cards)))
        parts.append(settings_section())
        parts.append(TABBAR)
        return "".join(parts)

    def body() -> str:
        return live() if wizard.complete() else setup_flow()

    def page() -> str:
        return f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#000000"><meta name="color-scheme" content="dark">
<title>ReelRelay</title><style>{CSS}</style></head><body>
<div class="topfade"></div>
<div class="wrap" id="live">{body()}</div>
<script>{JS}</script></body></html>"""

    class Handler(BaseHTTPRequestHandler):
        server_version = "ReelRelay"

        def log_message(self, *args) -> None:  # keep the console quiet
            pass

        def _authorized(self) -> bool:
            if not relay.cfg.dashboard_password:
                return True
            header = self.headers.get("Authorization", "")
            if header.startswith("Basic "):
                try:
                    _, _, pw = base64.b64decode(header[6:]).decode().partition(":")
                except Exception:
                    pw = ""
                if hmac.compare_digest(pw, relay.cfg.dashboard_password):
                    return True
            self.send_response(401)
            self.send_header("WWW-Authenticate", 'Basic realm="ReelRelay"')
            self.end_headers()
            return False

        def _send(self, body: str | bytes, status: int = 200, ctype: str = "text/html; charset=utf-8",
                  cache: str = "no-store") -> None:
            data = body.encode() if isinstance(body, str) else body
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", cache)
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(data)

        def _redirect(self) -> None:
            self.send_response(303)
            self.send_header("Location", "/")
            self.end_headers()

        def do_GET(self) -> None:
            if not self._authorized():
                return
            url = urllib.parse.urlparse(self.path)
            if url.path == "/":
                if "partial=1" in url.query:
                    return self._send(body())
                return self._send(page())
            q = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
            if url.path == "/connect/youtube":
                try:
                    port = self.server.server_address[1]
                    return self._go(wizard.youtube_start(q.get("account", ""),
                                                         f"http://127.0.0.1:{port}/oauth/youtube"))
                except Exception as e:
                    wizard.flash(q.get("account", "accounts"), False, f"Can't start Google sign-in: {e}")
                    return self._go("/#accounts")
            if url.path == "/oauth/youtube":
                state = q.get("state", "")
                name = wizard.youtube_flows.get(state, ("accounts",))[0]
                if q.get("error"):
                    wizard.youtube_flows.pop(state, None)
                    wizard.flash(name, False, f"Google sign-in was cancelled ({q['error']}).")
                else:
                    try:
                        wizard.youtube_finish(state, q.get("code", ""))
                    except SetupError as e:
                        wizard.flash(name, False, str(e))
                return self._go("/#accounts")
            if url.path == "/connect/uploadpost":
                try:
                    port = self.server.server_address[1]
                    return self._go(wizard.uploadpost_connect_url(f"http://127.0.0.1:{port}/uploadpost/done"))
                except SetupError as e:
                    wizard.flash("accounts", False, str(e))
                    return self._go("/")
            if url.path == "/uploadpost/done":
                try:
                    added = wizard.uploadpost_sync()
                    if added:
                        wizard.flash("accounts", True, f"Added {', '.join(added)}.")
                except SetupError as e:
                    wizard.flash("accounts", False, str(e))
                return self._go("/")
            if url.path == "/connect/tiktok":
                try:
                    return self._go(wizard.tiktok_start(q.get("account", "")))
                except Exception as e:
                    wizard.flash(q.get("account", "accounts"), False, f"Can't start TikTok sign-in: {e}")
                    return self._go("/#accounts")
            if url.path.startswith("/thumb/"):
                try:
                    video = relay.db.get_video(int(url.path.rsplit("/", 1)[1]))
                    tp = Path(video.thumb_path or "").resolve()
                    if not video.thumb_path or relay.cfg.videos_dir.resolve() not in tp.parents:
                        raise KeyError
                    return self._send(tp.read_bytes(), ctype="image/jpeg", cache="max-age=86400")
                except (KeyError, ValueError, OSError):
                    return self._send("Not found", 404)
            self._send("Not found", 404)

        def _form(self) -> dict[str, object]:
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_UPLOAD:
                raise ValueError("That file is too large (max 1 GB).")
            body = self.rfile.read(length)
            ctype = self.headers.get("Content-Type", "")
            if ctype.startswith("multipart/form-data"):
                msg = BytesParser(policy=HTTP).parsebytes(
                    f"Content-Type: {ctype}\r\n\r\n".encode() + body)
                out: dict[str, object] = {}
                self._multi = {}
                for part in msg.iter_parts():
                    name = part.get_param("name", header="content-disposition")
                    if not name:
                        continue
                    filename = part.get_filename()
                    payload = part.get_payload(decode=True) or b""
                    out[name] = (filename, payload) if filename else payload.decode("utf-8", "replace")
                    if not filename:
                        self._multi.setdefault(name, []).append(out[name])
                return out
            multi = urllib.parse.parse_qs(body.decode(), keep_blank_values=True)
            self._multi = multi
            return {k: v[0] for k, v in multi.items()}

        def _setup_action(self, action: str, form: dict[str, object]) -> None:
            f = {k: v for k, v in form.items()}
            g = lambda k: str(f.get(k) or "")  # noqa: E731
            if action == "tg_keys":
                wizard.save_telegram_keys(g("api_id"), g("api_hash"), g("tz"))
            elif action == "tg_forget":
                wizard.forget_telegram_keys()
            elif action == "tg_phone":
                wizard.send_code(g("phone"))
            elif action == "tg_webcode":
                wizard.web_code(g("code"), g("tz"))
            elif action == "tg_code":
                wizard.sign_in_code(g("code"))
            elif action == "tg_password":
                wizard.sign_in_password(g("password"))
            elif action == "tg_restart":
                wizard.restart_login()
            elif action == "tg_chats":
                wizard.save_chats(self._multi.get("chat", []))
                wizard.flash("groups", True, "Saved. Watching these now.")
            elif action == "acc_add":
                name = wizard.add_account(g("platform"), f)
                wizard.flash(name, True, f"Added {name}.")
            elif action == "acc_remove":
                wizard.remove_account(g("account"))
            elif action == "acc_schedule":
                wizard.update_schedule(g("account"), f)
                wizard.flash(g("account"), True, "Schedule saved. New videos follow it.")
            elif action == "tt_finish":
                wizard.tiktok_finish(g("account"), g("pasted"))
            elif action == "ig_token":
                wizard.instagram_token(g("account"), g("token"))
            elif action == "ig_pick":
                wizard.instagram_pick(g("account"), g("ig"), g("username"))
            elif action == "up_key":
                wizard.uploadpost_key(g("key"))
            elif action == "up_sync":
                added = wizard.uploadpost_sync()
                wizard.flash("accounts", bool(added), f"Added {', '.join(added)}." if added else
                             "No new accounts found. Sign in on Upload-Post's page first.")
            elif action == "up_forget":
                wizard.uploadpost_forget()
            elif action == "captions":
                wizard.save_captions(f)
                wizard.flash("captions", True, "Saved. Applies to the next posts.")

        def _go(self, url: str) -> None:
            self.send_response(302)
            self.send_header("Location", url)
            self.end_headers()

        def do_POST(self) -> None:
            if not self._authorized():
                return
            try:
                form = self._form()
            except ValueError as e:
                return self._send(esc(e), 413)
            if not hmac.compare_digest(str(form.get("csrf", "")), csrf):
                return self._send("This page is out of date. Reload it and try again.", 403)
            action = self.path.strip("/")
            if action == "quit" and QUIT_HOOK:
                self._send("ReelRelay has stopped. You can close this window.")
                threading.Timer(0.5, QUIT_HOOK).start()
                return
            try:
                if action == "pause":
                    relay.paused.set()
                    log.info("Posting paused from the dashboard")
                elif action == "resume":
                    relay.paused.clear()
                    relay.notify()
                    log.info("Posting resumed from the dashboard")
                elif action in ("retry", "postnow"):
                    pid = int(str(form["id"]))
                    if action == "retry":
                        relay.db.requeue(pid, utcnow())
                    else:
                        relay.db.reschedule(pid, utcnow())
                    relay.notify()
                elif action == "skip":
                    relay.db.skip(int(str(form["id"])))
                    relay.cleanup_files()
                elif action in ("postnow_video", "skip_video"):
                    for p in relay.db.posts_for_video(int(str(form["video"]))):
                        if action == "postnow_video":
                            relay.db.reschedule(p.id, utcnow())
                        else:
                            relay.db.skip(p.id)
                    relay.cleanup_files()
                    relay.notify()
                elif action == "retryall":
                    for row in relay.db.list_posts(status="failed", limit=10_000):
                        relay.db.requeue(row["id"], utcnow())
                    relay.notify()
                elif action == "check":
                    name = str(form["account"])
                    try:
                        wizard.flash(name, True, "✓ " + make_publisher(relay.cfg.account(name), relay.tokens).check())
                    except Exception as e:
                        wizard.flash(name, False, str(e))
                elif action in SETUP_ACTIONS:
                    key = SETUP_ACTIONS[action] or str(form.get("account") or "accounts")
                    try:
                        self._setup_action(action, form)
                    except SetupError as e:
                        wizard.flash(key, False, str(e))
                    except Exception as e:
                        log.exception("Setup step %s failed", action)
                        wizard.flash(key, False, f"Something went wrong: {e}")
                elif action == "upload":
                    upload = form.get("video")
                    if not isinstance(upload, tuple) or not upload[1]:
                        return self._send("No video file was received.", 400)
                    filename, data = upload
                    thumb = form.get("thumb")
                    thumb_bytes = thumb[1] if isinstance(thumb, tuple) and len(thumb[1]) < 2_000_000 else None
                    suffix = Path(filename or "video.mp4").suffix or ".mp4"
                    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix, dir=relay.cfg.videos_dir) as f:
                        f.write(data)
                        tmp = Path(f.name)
                    try:
                        vid = relay.ingest_local_file(tmp, str(form.get("caption") or ""), thumb_bytes)
                    finally:
                        tmp.unlink(missing_ok=True)
                    if not vid:
                        return self._send("That video was already added before, so it was skipped.", 409)
                    log.info("Video added by hand: %s", filename)
                else:
                    return self._send("Not found", 404)
            except Exception as e:
                log.exception("Dashboard action %s failed", action)
                return self._send(f"Something went wrong: {esc(e)}", 500)
            self._redirect()

    return Handler


def start_dashboard(relay: Relay, logs: LogBuffer) -> ThreadingHTTPServer:
    cfg = relay.cfg
    server = ThreadingHTTPServer((cfg.dashboard_host, cfg.dashboard_port),
                                 make_handler(relay, logs, secrets.token_urlsafe(24)))
    threading.Thread(target=server.serve_forever, name="dashboard", daemon=True).start()
    log.info("Dashboard: http://%s:%d", "127.0.0.1" if cfg.dashboard_host in ("0.0.0.0", "::") else
             cfg.dashboard_host, cfg.dashboard_port)
    return server
