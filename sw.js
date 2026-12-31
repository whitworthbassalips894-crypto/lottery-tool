'use strict';
const CACHE_NAME='three-in-three-v21'; // 与 app.js 的 APP_BUILD 一起提升
const assets=['./','./index.html','./src/engine.js','./src/data.js','./src/app.js','./data/draws.json','./manifest.json','./icon-192.png','./icon-512.png','./icon-180.png','./favicon-32.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE_NAME).then(cache=>cache.addAll(assets)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('kl8-tool-cache-')||k.startsWith('three-in-three-')&&k!==CACHE_NAME).map(k=>caches.delete(k)))).then(()=>self.clients.claim()).then(()=>{
  // 新版 sw 激活后通知所有页面刷新：用户可能只刷新了一次，这次加载的脚本请求
  // 仍由旧 sw 处理，要等下次刷新才拿到与 HTML 配套的脚本。主动广播让页面立即重载，
  // 避免「按钮在、切换没变化」的新旧脚本混用。
  self.clients.matchAll().then(clients=>{ for(const c of clients){ try{ c.postMessage({type:'sw-updated'}); }catch(e){} } });
})));
// 网络优先的判定：页面导航与代码资源（.js/.css/.html）必须每次拿最新版。
// 旧策略对 JS 用「先缓存、后台更新」：新版本上线后，浏览器里还留着旧 app.js，
// 新 HTML（有新按钮）配旧脚本（不认识新视图），点击新功能时旧脚本按默认分支渲染，
// 表现为「按钮有了但切换没变化」。代码资源一旦陈旧就会让功能失真，所以一律网络优先，
// 断网时才回退缓存，保证在线时永远拿到与 HTML 配套的脚本。
function isNetworkFirst(req,url){
  if(req.mode==='navigate') return true;
  return /\.(js|css|html)$/i.test(url.pathname);
}
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET') return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin) return; // 跨域请求始终直连
  // 上游开奖数据与本工具同域（…github.io/Number-selection-tool/…），也必须直连，
  // 否则「检查更新／一键同步」可能读到旧缓存，出现上游已更新却提示没有新增期次。
  if(url.pathname.indexOf('/Number-selection-tool/')===0) return;
  // 网络优先：有网就拿最新版并顺手更新缓存，断网才回退缓存。
  if(isNetworkFirst(req,url)){
    event.respondWith(
      fetch(req).then(res=>{
        const copy=res.clone();
        caches.open(CACHE_NAME).then(cache=>cache.put(req,copy));
        return res;
      }).catch(()=>caches.match(req).then(hit=>hit||caches.match('./index.html')))
    );
    return;
  }
  // 其余同域资源（图标、manifest 等纯静态资源）走「先给缓存、后台更新」：打开快，且下次打开就是新版。
  event.respondWith(
    caches.match(req).then(hit=>{
      const refresh=fetch(req).then(res=>{
        if(res&&res.ok){const copy=res.clone();caches.open(CACHE_NAME).then(cache=>cache.put(req,copy));}
        return res;
      }).catch(()=>hit);
      return hit||refresh;
    })
  );
});
