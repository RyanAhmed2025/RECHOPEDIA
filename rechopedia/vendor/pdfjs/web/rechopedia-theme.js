(() => {
  const theme = value => {
    const light=value==='light', root=document.documentElement;
    root.dataset.rchTheme=light?'light':'dark';
    root.style.colorScheme=light?'light':'dark';
  };
  theme(new URLSearchParams(location.search).get('theme'));
  addEventListener('message', e => {
    if (e.origin === location.origin && e.data?.type === 'rechopedia-theme') theme(e.data.theme);
  });
})();
