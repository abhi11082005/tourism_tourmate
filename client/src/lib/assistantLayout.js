// Shared geometry in CSS pixels. Mobile uses a roomy sheet instead of the
// floating button's narrow above/below space; desktop still anchors to the dock.
const clamp = (n, min, max) => Math.min(Math.max(n, min), max);
// On mobile browsers the keyboard can shrink and pan the visual viewport
// while the layout viewport (used by position:fixed) remains unchanged.
export function readAssistantViewport(win) {
  const w = win.innerWidth;
  const h = win.innerHeight;
  const visual = win.visualViewport;
  if (w >= 768 || !visual) return { w, h };
  return {
    w, h: visual.height, visualWidth: visual.width,
    offsetTop: visual.offsetTop, offsetLeft: visual.offsetLeft,
    keyboard: h - visual.height > 120 && visual.scale <= 1.05,
  };
}

export function observeAssistantViewport(win, callback) {
  const update = () => callback(readAssistantViewport(win));
  const visual = win.visualViewport;
  win.addEventListener('resize', update);
  visual?.addEventListener('resize', update);
  visual?.addEventListener('scroll', update);
  update();
  return () => {
    win.removeEventListener('resize', update);
    visual?.removeEventListener('resize', update);
    visual?.removeEventListener('scroll', update);
  };
}

export function assistantPopupLayout({ vp, target, size }) {
  const mobile = vp.w < 768;
  if (mobile) {
    const margin = 8;
    const compact = vp.keyboard || vp.h < 480;
    const top = compact ? margin : Math.min(88, Math.max(margin, vp.h - 280));
    const bottom = compact ? margin : 80;
    // Fixed independently of the draggable button: transitions on its dock
    // must not displace the sheet during keyboard resize.
    return { position: 'fixed', width: Math.max(0, (vp.visualWidth ?? vp.w) - 2 * margin),
      height: Math.max(0, vp.h - top - bottom),
      left: (vp.offsetLeft ?? 0) + margin, top: (vp.offsetTop ?? 0) + top,
      transformOrigin: 'center bottom', zIndex: 1 };
  }
  const margin = 16, topLimit = 88, gap = 12;
  const width = Math.min(480, vp.w - 2 * margin);
  const spaceAbove = target.y - topLimit - gap;
  const spaceBelow = vp.h - (target.y + size) - margin - gap;
  const above = spaceAbove >= spaceBelow;
  const available = Math.max(spaceAbove,spaceBelow);
  const right = target.x + size/2 > vp.w/2;
  const rawLeft = right ? target.x + size - width : target.x;
  const left = clamp(rawLeft,margin,Math.max(margin,vp.w-width-margin)) - target.x;
  if (available < 300) {
    const top = Math.min(topLimit, Math.max(margin,vp.h-280));
    return {width,height:Math.min(620,Math.max(0,vp.h-top-margin)),left,top:top-target.y,transformOrigin:'center',zIndex:1};
  }
  return { width, height: Math.min(620,available), left,
    ...(above ? { bottom:'100%', marginBottom:gap } : { top:'100%', marginTop:gap }),
    transformOrigin:`${right?'right':'left'} ${above?'bottom':'top'}` };
}

// Initially show four departures, but always keep the chosen one in view.
export function visibleQuoteDates(dates, slotId, expanded) {
  if (expanded || dates.length <= 4) return dates;
  const initial = dates.slice(0,4);
  const chosen = dates.find(d=>d.slotId===slotId);
  return chosen && !initial.includes(chosen) ? [...initial.slice(0,3),chosen] : initial;
}
