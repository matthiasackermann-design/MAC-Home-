self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('mac-home-'))await caches.delete(key);await self.clients.claim()})()));
self.addEventListener('push',event=>{
 let msg={};try{msg=event.data?.json()||{}}catch{}
 const body=typeof msg.body==='string'?msg.body.slice(0,500):'Du hast eine neue Mitteilung.';
 const provided=typeof msg.title==='string'?msg.title.trim():'';
 // iOS supplies the app name as the notification's sender subtitle.
 // Use the event as title for existing sender payloads rather than repeating MAC Home.
 const title=provided&&!/^mac[\s-]*home$/i.test(provided)?provided.slice(0,80):
  /^Test erfolgreich:/i.test(body)?'Testmitteilung':
  /^Rauch erkannt:/i.test(body)?'Rauch erkannt':
  /Der Praktikant hat die Reinigung beendet/i.test(body)?'Reinigung beendet':
  /Der Praktikant meldet eine Störung/i.test(body)?'Störung beim Praktikanten':
  /: Batteriestand /i.test(body)?'Batteriewarnung':
  / ist wieder geschlossen\.$/i.test(body)?'Fenster geschlossen':
  / geöffnet\.$/i.test(body)?'Fenster geöffnet':
  'Neue Mitteilung';
 event.waitUntil(self.registration.showNotification(title,{body,icon:'/mac-home-icon-297-192.png',badge:'/mac-home-icon-297-192.png',data:{url:'/'}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});const client=list.find(c=>new URL(c.url).origin===self.location.origin);if(client){await client.focus();return}await self.clients.openWindow('/')})());
});