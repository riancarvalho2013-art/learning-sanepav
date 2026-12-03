/* Learning Academy | Experience Motion 1.0
   Presentation-only Web Animations API. No API calls, network, state writes, HTML injection,
   replacement of controls, user tracking, or change to access/SCORM logic. */
(() => {
  'use strict';
  if (window.__learningExperienceMotionV1) return;
  const app = document.getElementById('app');
  if (!app || !window.MutationObserver || !window.matchMedia) return;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const running = new Set();
  const routeRegions = '.la22-hero,.la23-kpis,.la23-home-columns,.la23-feature-grid,.la22-catalog-grid';
  const sensitive = 'iframe,video,audio,canvas,form,[contenteditable=true],.scorm-v3-canvas,.a6-immersive,.lxp-immersive';
  const easing = 'cubic-bezier(.22,1,.36,1)';
  let frame = 0, previousRoute = null, previousRoot = null, pendingRoute = null, generation = 0;
  let previousPanels = new Set(), lastToast = '', toastVisible = false;
  const toast = document.getElementById('toast');
  function cancelAll() { for (const a of [...running]) a.cancel(); running.clear(); }
  function animate(el,frames,options) {
    if (reduced.matches || document.hidden || !el?.isConnected || typeof el.animate !== 'function') return;
    try {
      const a=el.animate(frames,{easing,fill:'none',...options});
      running.add(a);
      const remove=()=>running.delete(a);
      a.finished.then(remove,remove);
      // No permanent animation styles; the original DOM/ARIA and CSS remain authoritative.
    } catch { /* Progressive enhancement: absence of animation must not impede interaction. */ }
  }
  function eligible(el) {
    return !el.matches(sensitive) && !el.querySelector(sensitive) &&
      !el.contains(document.activeElement) && el.getClientRects().length>0;
  }
  function routeIn(root,epoch) {
    if (epoch!==generation || !root.isConnected || !root.matches('.la40-route-enter') ||
      reduced.matches || document.getElementById('modal')?.open) return;
    const candidates=[...root.querySelectorAll(routeRegions)];
    const regions=candidates.filter(el=>!candidates.some(other=>other!==el && other.contains(el)) && eligible(el)).slice(0,3);
    regions.forEach((el,i)=>animate(el,[{opacity:.88,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],{duration:240,delay:i*28}));
  }
  function sync() {
    frame=0;
    const shell=app.querySelector('.shell');
    const root=shell?.querySelector('#inside');
    if (!root) { if(previousRoot){generation++;cancelAll();} previousRoot=null;previousRoute=null;pendingRoute=null;previousPanels.clear();lastToast='';toastVisible=false;return; }
    const route=shell.querySelector('aside nav button[data-act="nav"].sel')?.dataset.id || root.dataset.la22Page || '';
    if (route && route!==previousRoute) {
      // Initial shell is stable, including after sign-in; animate actual subsequent navigation only.
      if(previousRoute!==null) { generation++;cancelAll();pendingRoute=root.matches('.la40-route-enter')?route:null; }
      previousRoute=route;
    }
    if(root!==previousRoot) previousRoot=root;
    if(pendingRoute && !root.querySelector('.la40-route-loading') && !root.matches('[aria-busy=true]')) {
      pendingRoute=null; const epoch=generation;
      // Let existing V21–V23 decorators run before measuring; no DOM mutation or route interception.
      requestAnimationFrame(()=>requestAnimationFrame(()=>routeIn(root,epoch)));
    }
    const panels=new Set([...shell.querySelectorAll('#academyTopbar .notification-list:not([hidden]),#academyTopbar .la23-profile-details[open] .la23-profile-menu')].filter(el=>el.getClientRects().length));
    for(const panel of panels) if(!previousPanels.has(panel)) animate(panel,[{opacity:.55,transform:'translateY(-4px)'},{opacity:1,transform:'translateY(0)'}],{duration:170});
    previousPanels=panels;
    if(toast){
      const visible=toast.getClientRects().length>0 && getComputedStyle(toast).visibility!=='hidden';
      const value=toast.textContent.trim();
      if(visible && value && (!toastVisible || value!==lastToast)) animate(toast,[{opacity:.6},{opacity:1}],{duration:160});
      toastVisible=visible;lastToast=value;
    }
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(sync);}
  // Class/open/hidden updates belong to existing controls; observe only, and coalesce in one frame.
  const observer=new MutationObserver(schedule);
  observer.observe(app,{subtree:true,childList:true,attributes:true,attributeFilter:['class','hidden','open','aria-busy']});
  if(toast) observer.observe(toast,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['style','hidden','class']});
  const motionChange=()=>{if(reduced.matches)cancelAll();schedule();};
  reduced.addEventListener?.('change',motionChange);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelAll();else schedule();});
  window.addEventListener('pagehide',cancelAll);
  Object.defineProperty(window,'__learningExperienceMotionV1',{value:true,configurable:false,writable:false});
  schedule();
})();
