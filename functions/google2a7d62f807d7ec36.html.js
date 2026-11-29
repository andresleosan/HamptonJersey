// PUB-14: Google Search Console's ownership file for the https://www.hamptonestatesjersey.com/ URL-prefix property, served
// at its exact path (a static .html would be redirected to the path without .html). Public by design; removing it
// unverifies the property.
const BODY = "google-site-verification: google2a7d62f807d7ec36.html";
export const onRequestGet = () => new Response(BODY, { headers: { "content-type": "text/html; charset=utf-8" } });
