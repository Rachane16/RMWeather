'use strict';
// Installable shell only. Deliberately no Cache API, offline LAB fallback,
// request logging or background storage of any authenticated response.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.headers.has('Authorization')||url.pathname.includes('/lab/')||url.pathname.includes('/auth/')||url.pathname.includes('/admin/'))return;
 event.respondWith(fetch(event.request));
});
