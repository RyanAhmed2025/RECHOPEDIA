/* The only Rython DOM adapter. */
(() => {
  let focusState = null;
  window.RADAPTER = {
    left: () => document.querySelector('#rch-left-host'),
    main: () => document.querySelector('#rch-main-host'),
    setLeftWidth: w => { const el=document.querySelector('#sidebarLeft'); if(el){ el.style.width=w+'px'; el.style.flexBasis=w+'px'; el.style.setProperty('--rch-left-width',w+'px'); } },
    showLeft: () => document.querySelector('#sidebarLeft')?.classList.remove('collapsed'),
    status: t => window.setStatus?.(t),
    command: (name, fn) => { (window.rchCommands ||= {})[name]=fn; },
    api: () => window.pywebview && window.pywebview.api,
    alert: (m,icon) => window.showDialog(m,icon),
    input: (m,d) => window.showInputDialog(m,d),
    confirm: (m,ok) => window.rchAskConfirm ? window.rchAskConfirm(m,ok) : Promise.resolve(false),
    right: () => document.querySelector('#rch-right-host'),
    openRight: () => document.querySelector('#sidebarRight')?.classList.remove('collapsed'),
    closeRight: () => document.querySelector('#sidebarRight')?.classList.add('collapsed'),
    isRightOpen: () => { const e=document.querySelector('#sidebarRight'); return !!e && !e.classList.contains('collapsed'); },
    focusMode: on => {
      const l=document.querySelector('#sidebarLeft'), r=document.querySelector('#sidebarRight');
      if(on){ if(focusState) return; focusState={l:l?.classList.contains('collapsed'),r:r?.classList.contains('collapsed')}; l?.classList.add('collapsed'); r?.classList.add('collapsed'); document.body.classList.add('rch-focus-mode'); }
      else if(focusState){ l?.classList.toggle('collapsed',focusState.l); r?.classList.toggle('collapsed',focusState.r); focusState=null; document.body.classList.remove('rch-focus-mode'); }
    },
    unibarInput: () => document.querySelector('#unibarInput'),
    unibarHost: () => document.querySelector('#unibar'),
    unibarClose: () => { window.closeUnibar?.(); document.querySelector('#unibarInput')?.blur(); },
  };
})();
