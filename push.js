/* MAC Home Push */
(()=>{
'use strict';
const PAGE='Push-Benachrichtigungen', SENSOR='sensor.mac_home_push_bridge', SOURCE='https://github.com/matthiasackermann-design/MAC-Home-';
const initial=()=>({enabled:false,windowOpen:true,windowClosed:false,windowDelay:15,windows:null,robotDone:false,robotError:false,battery:false,batteryLevel:20,smoke:false,quiet:false,quietStart:'22:00',quietEnd:'07:00'});
let prefs=initial(), device='', reg=null, pub='', addon=null, saved=null, busy=false, note='', dirty=false, loaded=false, lastHa='', entered=false;
try{device=localStorage.getItem('mac-home-push-device-v1')||crypto.randomUUID();localStorage.setItem('mac-home-push-device-v1',device)}catch{}
const support=()=>('serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window);
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const ha=()=>!demoMode&&liveStatus==='Verbunden';
const check=e=>{if(e!==liveEpoch||!ha())throw Error('Home Assistant nicht verbunden. Bitte erneut versuchen.')};
const api=(endpoint,method='get',data,timeout=30000)=>{if(!ha())return Promise.reject(Error('Bitte zuerst Home Assistant verbinden.'));return liveRequest('supervisor/api',{endpoint,method,data,timeout:null},timeout)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const find=(list,repo)=>Array.isArray(list)?list.find(a=>typeof a.slug==='string'&&/^[a-z0-9]+_mac_home_push$/.test(a.slug)&&a.name==='MAC Home Push'&&(!repo||a.slug===repo+'_mac_home_push')):null;
const status=()=>liveStates.get(SENSOR);
const fresh=x=>x?.state==='ready'&&Number.isFinite(Date.parse(x.attributes?.heartbeat))&&Math.abs(Date.now()-Date.parse(x.attributes.heartbeat))<90000&&typeof x.attributes?.public_key==='string';
const keyBytes=k=>Uint8Array.from(atob(k.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(k.length/4)*4,'=')),c=>c.charCodeAt(0));
function statusText(){if(!ha())return 'Home Assistant nicht verbunden';if(!addon)return 'Push-Dienst noch nicht eingerichtet';if(addon.state!=='started')return 'Push-Dienst nicht gestartet';if(!fresh(status()))return 'Push-Dienst startet oder ist nicht erreichbar';const d=status().attributes?.devices?.[device];if(!saved)return 'Bereit zur Aktivierung';if(!d||d.revision!==saved.revision)return 'Einstellungen werden noch übernommen';if(d.last_result&&d.last_result!=='ok')return 'Versand: '+d.last_result;return saved.prefs.enabled?'Aktiv auf diesem Gerät':'Deaktiviert auf diesem Gerät'}
function say(t){note=t;const el=document.querySelector('[data-push-note]');if(el)el.textContent=t;const s=document.querySelector('[data-push-status]');if(s)s.textContent=statusText()}
function redraw(){if(page===PAGE){$('view').innerHTML=panel();$('subtitle').textContent=PAGE;}}
function set(k,v){if(busy)return;prefs[k]=v;dirty=true;redraw()}
function candidates(){try{return windowContacts293().filter(x=>safeEntity293(x.entity_id)).map(x=>({id:x.entity_id,title:String(x.attributes?.friendly_name||x.entity_id)})).sort((a,b)=>a.title.localeCompare(b.title,'de'))}catch{return []}}
function robotSensor(k){try{return [...liveStates.values()].find(x=>belongs297(x)&&liveDomain(x)==='sensor'&&robotLabelEntry297(x)?.[0]===k&&safeEntity293(x.entity_id))?.entity_id||null}catch{return null}}
const btn=(label,action,disabled=false,outline=false)=>'<button type="button" class="'+(outline?'outline':'')+'" onclick="'+action+'" '+(disabled?'disabled':'')+'>'+esc(label)+'</button>';
const toggle=(label,k)=>row(esc(label),busy?'<small>'+ (prefs[k]?'An':'Aus')+'</small>':sw(!!prefs[k],"macPush.set('"+k+"',"+!prefs[k]+")",label));
function panel(){
 const permission=support()?Notification.permission:'nicht unterstützt', cs=candidates(), ids=new Set(prefs.windows===null?cs.map(x=>x.id):prefs.windows);
 const connected=ha(), ready=addon?.state==='started'&&fresh(status()), available=support()&&!!reg&&!!pub&&ready&&connected&&!!device;
 const windows=cs.length?cs.map(x=>row(esc(x.title),'<input type="checkbox" aria-label="'+esc(x.title)+'" '+(ids.has(x.id)?'checked':'')+' '+(busy?'disabled':'')+' onchange="macPush.window(\''+x.id+'\',this.checked)">','window')).join(''):'<small>Fensterkontakte erscheinen nach der Verbindung mit Home Assistant.</small>';
 const done=robotSensor('cleaning_status');
 return '<button class="back" onclick="go(\'Einstellungen\')">‹ Einstellungen</button><h1>Push-Benachrichtigungen</h1><p class="lead">Wähle deine Meldungen. Home Assistant versendet sie auch bei geschlossener App.</p>'+
 card('alert','Push-Dienst','<p class="notice" data-push-status>'+esc(statusText())+'</p><p><small>'+esc(!support()?'Web-Push ist in diesem Browser nicht verfügbar. Öffne MAC Home als Web-App vom Homescreen (iOS ab 16.4).':permission==='denied'?'Mitteilungen sind blockiert. Erlaube sie in den iPhone-Einstellungen.':!standalone()?'Auf dem iPhone: MAC Home zum Home-Bildschirm hinzufügen und von dort öffnen.':'Mitteilungserlaubnis: '+(permission==='granted'?'Erteilt':'Noch nicht erteilt'))+'</small></p>'+
 (!ready?btn('Push-Dienst einrichten','macPush.setup()',busy||!connected):'')+
 '<div class="toolbar">'+btn(saved?.prefs?.enabled?'Mitteilungen erneut verbinden':'Mitteilungen erlauben','macPush.enable()',busy||!available)+btn('Status aktualisieren','macPush.refresh()',busy,true)+'</div><p data-push-note class="muted" role="status">'+esc(note)+'</p>')+
 card('window','Fenster & Türen',toggle('Fenster geöffnet', 'windowOpen')+
 '<label class="advfield"><span>Erinnerung nach Minuten (0 = sofort)</span><input type="number" min="0" max="1440" step="1" value="'+prefs.windowDelay+'" '+(busy?'disabled':'')+' onchange="macPush.set(\'windowDelay\',Math.max(0,Math.min(1440,Math.floor(+this.value||0))))"></label>'+
 toggle('Fenster wieder geschlossen','windowClosed')+'<details '+(prefs.windows!==null?'open':'')+'><summary>Fensterkontakte auswählen ('+ids.size+')</summary>'+windows+'</details>')+
 card('cleaning','Der Praktikant',toggle('Reinigung abgeschlossen','robotDone')+(!done?'<p><small>Der Abschluss-Sensor ist noch nicht verfügbar. Keine Rückkehr zur Station wird als erfolgreicher Abschluss ausgegeben.</small></p>':'')+toggle('Störung / Fehler','robotError'))+
 card('shield','Sicherheit & Geräte',toggle('Batterie eines Sensors niedrig','battery')+
 '<label class="advfield"><span>Batteriewarnung ab (%)</span><input type="number" min="1" max="100" step="1" value="'+prefs.batteryLevel+'" '+(busy?'disabled':'')+' onchange="macPush.set(\'batteryLevel\',Math.max(1,Math.min(100,Math.floor(+this.value||20))))"></label>'+
 toggle('Rauchmelder ausgelöst','smoke')+'<p><small>Zusätzliche Information, ersetzt keinen Rauchmelder.</small></p>')+
 card('moon','Ruhezeiten',toggle('Normale Meldungen pausieren','quiet')+
 '<div class="push-quiet-times2944"><label class="advfield"><span>Von</span><input type="time" value="'+esc(prefs.quietStart)+'" '+(busy?'disabled':'')+' onchange="macPush.set(\'quietStart\',this.value)"></label><label class="advfield"><span>Bis</span><input type="time" value="'+esc(prefs.quietEnd)+'" '+(busy?'disabled':'')+' onchange="macPush.set(\'quietEnd\',this.value)"></label></div><small>Rauchmeldungen werden von dieser MAC-Home-Ruhezeit nicht unterdrückt. iPhone-Fokus gilt weiterhin.</small>')+
 card('settings','Auf diesem Gerät',toggle('Benachrichtigungen aktiv','enabled')+'<p><small>'+(dirty?'Nicht gespeicherte Änderungen.':'Alle Kategorien sind separat einstellbar. Einstellungen werden auf Home Assistant gespeichert.')+'</small></p><div class="toolbar">'+btn('Einstellungen speichern','macPush.save()',busy||!available)+btn('Test senden','macPush.test()',busy||!available||!saved?.prefs?.enabled||dirty,true)+'</div>'+
 (saved?btn('Push-Zugang trennen','macPush.disable()',busy||!connected,true):''));
}
function readOptions(info){const raw=info?.options?.devices_json;if(typeof raw!=='string')throw Error('Push-Konfiguration nicht vollständig gelesen. Nichts überschrieben.');let ds;try{ds=JSON.parse(raw)}catch{throw Error('Ungültige Push-Konfiguration. Nichts überschrieben.')}if(!Array.isArray(ds)||ds.some(d=>!d||typeof d.id!=='string'||!d.subscription||!d.prefs))throw Error('Push-Konfiguration unvollständig. Nichts überschrieben.');return ds}
async function findAddon(){const listing=await api('/addons');return find(listing.addons||listing.apps)}
async function worker(){
 if(!support())return;
 reg=await navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'});
 await reg.update();
 reg=await Promise.race([navigator.serviceWorker.ready,sleep(15000).then(()=>{throw Error('Browser-Push noch nicht bereit. MAC Home neu öffnen.')})]);
}
async function refresh(force=false){
 if(busy&&!force)return;
 try{
  if(support())await worker();
  if(!ha()){addon=null;pub='';return}
  const e=liveEpoch;
  addon=await findAddon();check(e);
  if(!addon){pub='';loaded=false;if(!dirty){prefs={...initial(),robotDone:!!robotSensor('cleaning_status')}}lastHa=liveUrl;return}
  if(addon.state==='started'&&fresh(status()))pub=status().attributes.public_key;else pub='';
  const info=await api('/addons/'+addon.slug+'/info');check(e);
  saved=readOptions(info).find(d=>d.id===device)||null; 
  if(!dirty||lastHa&&lastHa!==liveUrl){prefs={...initial(),robotDone:!!robotSensor('cleaning_status'),...(saved?.prefs||{})};dirty=false}loaded=true;lastHa=liveUrl;
  if(saved&&saved.prefs.enabled&&support()&&Notification.permission!=='granted')note='Mitteilungserlaubnis am Gerät prüfen.';
 }catch(e){note=String(e.message||'Push-Status nicht lesbar.').slice(0,160)}
 finally{redraw()}
}
async function waitReady(e,after=0,revision=null){
 for(let i=0;i<30;i++){
  check(e);const x=status(),d=x?.attributes?.devices?.[device];
  if(fresh(x)&&Date.parse(x.attributes.heartbeat)>=after&&(!revision||d?.revision===revision)){pub=x.attributes.public_key;return d}
  await sleep(2000)
 }
 throw Error('Push-Dienst nicht bestätigt. Bitte Status aktualisieren.')
}
async function setup(){
 if(busy||!ha())return;
 if(!confirm('MAC Home Push auf deinem Home Assistant installieren und starten? Es wird nur der Push-Dienst ergänzt, bestehende Geräte bleiben unverändert.'))return;
 const e=liveEpoch;busy=true;say('Push-Dienst wird geprüft …');redraw();
 try{
  addon=await findAddon();check(e);
  if(!addon){
   let store=await api('/store');check(e);
   const getRepo=st=>(st.repositories||[]).find(r=>String(r.source).replace(/\.git$|\/$/,'').toLowerCase()===SOURCE.toLowerCase());
   if(!getRepo(store)){await api('/store/repositories','post',{repository:SOURCE},180000);check(e)}
   await api('/store/reload','post',{},180000);check(e);
   store=await api('/store');const repo=getRepo(store);if(!repo)throw Error('MAC-Home-Quelle nicht verfügbar.');
   const item=find(store.addons||store.apps,repo.slug);
   if(!item)throw Error('Push-Dienst noch nicht in der App-Quelle gefunden.');
   say('Push-Dienst wird auf dem Pi installiert. Bitte App geöffnet lassen …');
   if(!item.installed)await api('/store/addons/'+item.slug+'/install','post',{},480000);
   check(e);addon=await findAddon();
   if(!addon||addon.slug!==item.slug)throw Error('Installation noch nicht bestätigt.');
  }
  if(addon.state!=='started'){const after=Date.now()-2000;say('Push-Dienst startet …');await api('/addons/'+addon.slug+'/start','post',{},180000);check(e);await waitReady(e,after)}
  else await waitReady(e);
  await worker();note='Bereit. Jetzt Mitteilungen erlauben und Kategorien einstellen.';
 }catch(e){note=String(e.message||'Einrichtung fehlgeschlagen.').slice(0,180)}
 finally{busy=false;await refresh(true)}
}
function payload(){
 const next={...prefs,windows:prefs.windows===null?candidates().map(x=>x.id):prefs.windows};
 next.robotDoneEntity=robotSensor('cleaning_status')||saved?.prefs?.robotDoneEntity||null;
 next.robotErrorEntity=robotSensor('error')||saved?.prefs?.robotErrorEntity||null;
 
 return next;
}
async function apply(entry,action){
 const e=liveEpoch;
 addon=await findAddon();check(e);if(!addon||addon.state!=='started')throw Error('Push-Dienst nicht verfügbar.');
 const info=await api('/addons/'+addon.slug+'/info');check(e);
 let ds=readOptions(info);if(entry&&!ds.some(d=>d.id===device)&&ds.length>=20)throw Error('Maximal 20 Geräte.');
 ds=ds.filter(d=>d.id!==device);if(entry)ds.push(entry);
 await api('/addons/'+addon.slug+'/options','post',{options:{devices_json:JSON.stringify(ds)}},60000);check(e);
 const verify=readOptions(await api('/addons/'+addon.slug+'/info'));if(entry?!verify.some(d=>d.id===device&&d.revision===entry.revision):verify.some(d=>d.id===device))throw Error('Speicherung nicht bestätigt.');
 const after=Date.now()-2000;say('Einstellungen gespeichert. Nur der Push-Dienst startet neu …');
 await api('/addons/'+addon.slug+'/restart','post',{},180000);check(e);
 const running=await waitReady(e,after,entry?.revision||null);
 if(!entry&&status()?.attributes?.devices?.[device])throw Error('Abmeldung noch nicht bestätigt.');
 saved=entry;dirty=false;
 if(entry&&action==='test'){
   if(running?.test_nonce!==entry.test_nonce||running?.test_result!=='ok')throw Error('Test: '+(running?.test_result||'Versand noch nicht bestätigt'));
   say('Test wurde vom Push-Dienst angenommen. Bitte iPhone-Mitteilung prüfen.');
 }else say(entry?'Einstellungen aktiv auf Home Assistant.':'Push-Zugang auf Home Assistant entfernt.');
}
function enable(){
 if(busy||!reg||!pub||!ha())return;
 if(Notification.permission==='denied'){say('Bitte Mitteilungen in den iPhone-Einstellungen erlauben.');return}
 let pending;try{pending=reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:keyBytes(pub)})}catch(e){say('Mitteilungen konnten nicht aktiviert werden.');return}
 busy=true;say('Mitteilungserlaubnis wird eingerichtet …');redraw();
 pending.then(async sub=>{
  prefs.enabled=true;dirty=true;
  const entry={id:device,subscription:sub.toJSON(),prefs:payload(),revision:crypto.randomUUID(),test_nonce:saved?.test_nonce||''};
  await apply(entry,'save')
 }).catch(e=>say(String(e.message||'Mitteilungserlaubnis nicht erteilt.').slice(0,160))).finally(()=>{busy=false;redraw()});
}
async function save(test=false){
 if(busy||!reg||!pub||!ha())return;
 busy=true;redraw();
 try{
  const sub=await reg.pushManager.getSubscription();
  if(!sub)throw Error('Bitte zuerst Mitteilungen erlauben.');
  const entry={id:device,subscription:sub.toJSON(),prefs:payload(),revision:crypto.randomUUID(),test_nonce:test?crypto.randomUUID():saved?.test_nonce||''};
  await apply(entry,test?'test':'save');
 }catch(e){say(String(e.message||'Speichern fehlgeschlagen.').slice(0,180))}
 finally{busy=false;redraw()}
}
async function disable(){
 if(busy||!saved||!ha()||!confirm('Push-Benachrichtigungen auf diesem Gerät vollständig abmelden?'))return;
 busy=true;redraw();
 try{await apply(null,'disable');const sub=await reg?.pushManager.getSubscription();if(sub)await sub.unsubscribe();prefs=initial();saved=null;dirty=false}
 catch(e){say(String(e.message||'Abmeldung fehlgeschlagen.').slice(0,160))}
 finally{busy=false;redraw()}
}
const before=render;
render=function(){
 before();
 if(page==='Einstellungen')$('view').insertAdjacentHTML('beforeend',card('alert','Push-Benachrichtigungen','<p><small>Meldungen für Fenster, Praktikant, Batterien und Sicherheit verwalten.</small></p>'+btn('Push-Einstellungen öffnen','go(\''+PAGE+'\')')));
 if(page===PAGE){redraw();if(!entered){entered=true;refresh()}}
 else entered=false;
};
const liveBefore=livePaint;
livePaint=function(){if(page===PAGE){status293();const el=document.querySelector('[data-push-status]');if(el)el.textContent=statusText();return}liveBefore()};
window.macPush={setup,refresh,enable,save:()=>save(false),test:()=>save(true),disable,set,window:(id,on)=>{if(busy||!safeEntity293(id))return;const s=new Set(prefs.windows===null?candidates().map(x=>x.id):prefs.windows);on?s.add(id):s.delete(id);set('windows',[...s])}};
render();
})();