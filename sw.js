self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('mac-home-'))await caches.delete(key);await self.clients.claim()})()));
self.addEventListener('push',event=>{
 let msg={};try{msg=event.data?.json()||{}}catch{}
 const title=typeof msg.title==='string'?msg.title.slice(0,80):'MAC Home';
 const body=typeof msg.body==='string'?msg.body.slice(0,500):'Du hast eine neue Mitteilung.';
 event.waitUntil(self.registration.showNotification(title,{body,icon:'/mac-home-icon-297-192.png',badge:'/mac-home-icon-297-192.png',data:{url:'/'}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{const list=await self.clients.matchAll({type:'window',includeUncontrolled:true});const client=list.find(c=>new URL(c.url).origin===self.location.origin);if(client){await client.focus();return}await self.clients.openWindow('/')})());
});