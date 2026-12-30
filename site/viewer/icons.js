const icons={
box:'M12 2 22 7.5V17L12 22 2 17V7.5Z M2 7.5 12 13 22 7.5 M12 13V22 M7 5l10 5.5',
plan:'M3 3h18v12h-8v6H3z M3 11h4m3 0h3v4m0-12v4',
walk:'M13.5 5a1.6 1.6 0 1 1 0-3.2 1.6 1.6 0 1 1 0 3.2M5 12l2-4 5-1 3 4 4 1 M12 7l-2 7 4 2.5 2 5 M10 14l-1 4-4 4',
levels:'m2 8 10-5 10 5-10 5z M2 12l10 5 10-5 M2 16l10 5 10-5',
left:'m14.5 6-6 6 6 6',right:'m9.5 6 6 6-6 6',
plus:'M5 12h14M12 5v14',minus:'M5 12h14',
help:'M22 12A10 10 0 1 1 2 12a10 10 0 0 1 20 0 M9 9a3 3 0 1 1 5 2.3q-2 1.4-2 2.7 M12 17h.01',
full:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
exit:'M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6',
close:'M5 5l14 14M19 5 5 19',
share:'M8 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M7.7 10.6l7.6-4.2m-7.6 7.1 7.6 4.1'
}
export function icon(el,key,label){
 if(label)el.setAttribute('aria-label',label)
 el.title=el.getAttribute('aria-label')||'Choose floor'
 el.querySelector('svg')?.remove()
 el.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+icons[key]+'"/></svg>')
}
document.querySelectorAll('[data-icon]').forEach(el=>icon(el,el.dataset.icon))
