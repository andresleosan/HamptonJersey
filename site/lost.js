// The page that does not exist (404.html): under it, the newest homes, as on the page of a home that is gone. Without them it is whole.
fetch("/api/listings").then(r => r.json()).then(raw => {
  document.querySelector("#app").insertAdjacentHTML("beforeend", otherHomes("On our books today", homePicks(freeFirst(publicProps(raw)), 3)));
}).catch(() => {});
