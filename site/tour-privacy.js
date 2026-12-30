// External players are mounted only after the visitor chooses to connect.
function tourProvider(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    return new Map([['my.matterport.com','Matterport'], ['player.vimeo.com','Vimeo'],
      ['www.youtube-nocookie.com','YouTube']]).get(u.hostname) || null;
  } catch { return null; }
}
function privateEmbedUrl(value) {
  if (!tourProvider(value)) return null;
  const u = new URL(value);
  if (u.hostname === 'player.vimeo.com') u.searchParams.set('dnt', '1');
  return u.href;
}
// Listing videos have a smaller contract than existing tours. Defend the
// browser too if an API response contains an unsupported or malformed URL.
function listingVideoUrl(value) {
  if (typeof value !== 'string' || value.length > 500 || value !== value.trim()) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return null;
    if (u.hostname === 'player.vimeo.com') {
      if (!/^\/video\/\d+$/.test(u.pathname) || [...u.searchParams].some(([key, val]) =>
        !((key === 'h' && /^[A-Za-z0-9_-]{1,128}$/.test(val)) || (key === 'dnt' && ['0', '1'].includes(val))))) return null;
    } else if (u.hostname === 'www.youtube-nocookie.com') {
      if (!/^\/embed\/[A-Za-z0-9_-]{1,128}$/.test(u.pathname) || [...u.searchParams].some(([key, val]) =>
        !(['start', 'end'].includes(key) && /^\d{1,8}$/.test(val)))) return null;
    } else return null;
    const keys = [...u.searchParams.keys()];
    return new Set(keys).size === keys.length ? privateEmbedUrl(u.href) : null;
  } catch { return null; }
}
// cover: the photo of the home, as HTML of our own (foto() in pages.js), behind the question.
function mountTourGate(container, {url, title, kind = 'tour', cover = '', onLoaded = () => {}}) {
  const local = kind==='tour' && /^https:\/\/www\.hamptonestatesjersey\.com\/viewer\/\?tour=[\w-]{1,80}\/[a-f0-9]{32}$/.test(url);
  const source = local ? new URL(url).pathname+new URL(url).search : privateEmbedUrl(url), provider = tourProvider(url), item = kind === 'video' ? 'video' : 'tour',
    thing = item === 'video' ? 'the video' : 'the 3D tour', start = `${item === 'video' ? 'Play' : 'Start'} ${thing}`;
  let timer, disposed = false;
  const clear = () => { clearTimeout(timer); container.replaceChildren(); };
  const button = (label, fn) => { const b = document.createElement('button'); b.type = 'button';
    b.className = 'btn tour-gate-button'; b.textContent = label; b.addEventListener('click', fn);
    b.addEventListener('focus', () => {
      const win = container.ownerDocument.defaultView;
      win.requestAnimationFrame(() => {
        if (!b.isConnected || container.ownerDocument.activeElement !== b) return;
        const bar = container.ownerDocument.querySelector('.mbar');
        if (!bar) return;
        const r = b.getBoundingClientRect(), m = bar.getBoundingClientRect();
        if (m.width && m.height && r.bottom > m.top && r.top < m.bottom && r.right > m.left && r.left < m.right)
          win.scrollBy(0, r.bottom - m.top + 12);
      });
    });
    return b; };
  const externalLink = () => {
    try { const u = new URL(url); if (u.protocol !== 'https:' || u.username || u.password) return null;
      const a = document.createElement('a'); a.href = local ? source : u.href; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.textContent = `Open ${thing} ${provider ? `on ${provider}` : 'in a new tab'}`; return a;
    } catch { return null; }
  };
  const poster = (focus = false) => {
    if (disposed) return;
    clear();
    const panel = document.createElement('div'); panel.className = 'tour-gate';
    const name = document.createElement('p'); name.className = 'heading'; name.textContent = item === 'video' ? `Watch ${title}` : `Walk round ${title} in 3D`;
    const message = document.createElement('p');
    message.textContent = local ? "Explore this home with Hampton Estates." : `The ${item} plays from ${provider || 'another website'}. When you ${item === 'video' ? 'play' : 'start'} it, your browser connects to ${provider || 'that website'}, which receives your IP address and may store data in your browser.`;
    panel.append(name, message);
    if (source) { const load = button(start, loadPlayer); panel.append(load); if (focus) requestAnimationFrame(() => load.focus()); }
    else { const link = externalLink(); if (link) panel.append(link); }
    if (cover) { const photo = document.createElement('div'); photo.className = 'ph'; photo.innerHTML = cover; container.append(photo); }
    container.append(panel);
  };
  function showError(message) {
    const error = document.createElement('div'); error.className = 'tour-gate-error'; error.setAttribute('role', 'alert');
    const text = document.createElement('p'); text.textContent = message; error.append(text);
    error.append(button('Try again', () => { clear(); loadPlayer(); }));
    const back = button(`Close ${thing}`, () => poster(true)); back.classList.add('ghost'); error.append(back);
    const link = externalLink(); if (link) error.append(link); container.append(error);
  }
  function loadPlayer() {
    if (disposed || !source || container.querySelector('iframe')) return;
    clear();
    if (!container.ownerDocument.defaultView.navigator.onLine) {
      showError(`You appear to be offline. The ${item} needs a connection.`); return;
    }
    const frame = document.createElement('iframe'); frame.src = source; frame.title = `${item === 'video' ? 'Video' : '3D tour'}: ${title}`;
    frame.allow = 'fullscreen; xr-spatial-tracking'; frame.allowFullscreen = true;
    const unload = button(`Close ${thing}`, () => poster(true)); unload.classList.add('tour-gate-unload');
    container.append(frame); if (!local) container.append(unload); frame.focus(); onLoaded();
    frame.addEventListener('load', () => { clearTimeout(timer); container.querySelector('.tour-gate-error')?.remove(); }, {once:true});
    timer = setTimeout(() => {
      if (disposed || !frame.isConnected) return;
      showError(`The ${item} is taking longer than usual to load.`);
    }, 20000);
  }
  if (local) loadPlayer(); else poster();
  return () => { disposed = true; clear(); };
}
if (typeof module !== 'undefined') module.exports = {tourProvider, privateEmbedUrl, listingVideoUrl, mountTourGate};
