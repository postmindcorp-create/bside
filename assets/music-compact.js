/* Responsive controls reuse the existing player; this module never creates audio. */
(function(){
  'use strict';
  const bar=document.getElementById('siteMusicbar');
  const toggle=document.getElementById('musicToggle');
  const title=document.getElementById('musicNowTitle');
  const controls=['musicPrevious','musicToggle','musicStop','musicNext'].map(id=>document.getElementById(id));
  if(!bar||!toggle||!title||controls.some(control=>!control)||bar.classList.contains('music-layer--compact')||typeof window.matchMedia!=='function')return;

  const media=window.matchMedia('(max-width: 760px)');
  const panel=document.createElement('div');
  panel.id='musicControlsPanel';panel.className='music-layer__panel';
  panel.setAttribute('role','group');panel.setAttribute('aria-label','음악 재생 조작');
  const info=document.createElement('div');
  info.className='music-info';
  title.setAttribute('aria-label',title.textContent+' · 음악 목록 보기');
  info.append(title);
  const position=document.getElementById('musicPosition');
  if(position)info.append(position);
  panel.append(info,...controls);

  const compactPlay=toggle.cloneNode(true);
  compactPlay.id='musicCompactToggle';compactPlay.classList.add('music-compact__play');
  const expand=document.createElement('button');
  expand.id='musicCompactExpand';expand.type='button';expand.className='music-compact__expand';
  expand.setAttribute('aria-controls',panel.id);expand.setAttribute('aria-expanded','false');
  const wave=document.createElement('span');wave.className='music-compact__wave';wave.setAttribute('aria-hidden','true');
  for(let i=0;i<3;i++)wave.appendChild(document.createElement('i'));
  const name=document.createElement('span');name.className='music-compact__title';
  const arrow=document.createElement('span');arrow.className='music-compact__arrow';arrow.setAttribute('aria-hidden','true');
  expand.append(wave,name,arrow);bar.append(compactPlay,expand,panel);
  bar.classList.add('music-layer--compact');

  let opened=false;
  function syncControls(){
    if(name.textContent!==title.textContent){
      name.textContent=title.textContent;
      title.setAttribute('aria-label',title.textContent+' · 음악 목록 보기');
    }
    compactPlay.disabled=toggle.disabled;
    for(const attribute of ['aria-label','aria-pressed','aria-busy']){
      const value=toggle.getAttribute(attribute);
      if(value===null)compactPlay.removeAttribute(attribute);else compactPlay.setAttribute(attribute,value);
    }
    expand.setAttribute('aria-label',title.textContent+' · 음악 조작 '+(opened?'접기':'펼치기'));
    expand.title=title.textContent;
  }
  function setOpen(value,restoreFocus=false){
    opened=media.matches&&value;
    bar.classList.toggle('is-expanded',opened);
    expand.setAttribute('aria-expanded',String(opened));
    panel.hidden=media.matches&&!opened;
    panel.inert=panel.hidden;
    syncControls();
    if(opened)title.focus({preventScroll:true});
    else if(restoreFocus&&media.matches)expand.focus({preventScroll:true});
  }
  function syncMode(){
    const active=document.activeElement;
    const panelHadFocus=panel.contains(active);
    const compactHadFocus=active===compactPlay||active===expand;
    compactPlay.hidden=!media.matches;expand.hidden=!media.matches;
    setOpen(false);
    if(media.matches&&panelHadFocus)compactPlay.focus({preventScroll:true});
    else if(!media.matches&&compactHadFocus)toggle.focus({preventScroll:true});
  }
  compactPlay.addEventListener('click',()=>toggle.click());
  expand.addEventListener('click',()=>setOpen(!opened,true));
  title.addEventListener('click',()=>setOpen(false));
  document.addEventListener('pointerdown',event=>{if(opened&&!bar.contains(event.target))setOpen(false)},true);
  document.addEventListener('focusin',event=>{if(opened&&!bar.contains(event.target))setOpen(false)});
  document.addEventListener('keydown',event=>{if(opened&&event.key==='Escape'){event.preventDefault();setOpen(false,true)}});
  window.addEventListener('hashchange',()=>setOpen(false));
  if(typeof media.addEventListener==='function')media.addEventListener('change',syncMode);
  else if(typeof media.addListener==='function')media.addListener(syncMode);
  if(typeof window.MutationObserver==='function'){
    const observer=new window.MutationObserver(syncControls);
    observer.observe(title,{childList:true,characterData:true,subtree:true});
    observer.observe(toggle,{attributes:true,attributeFilter:['aria-label','aria-pressed','aria-busy','disabled']});
  }
  syncControls();syncMode();
})();
