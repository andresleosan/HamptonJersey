// /sell: the cover of your home. Without this script choosing a parish still lights it. What is typed stays here: nothing is
// sent or kept. The size of the name is worked out by nameFit, in pages.js: these pages do not carry it, so it comes, with the
// lib.js it needs, at the first press or key in the field.
const box = document.querySelector(".cover-maker"), $ = id => box.querySelector(id);
const field = $("#cover-input"), name = $("#cover-name"), still = name.textContent;
const script = src => new Promise((ok, no) => document.head.append(Object.assign(document.createElement("script"), { src, async: false, onload: ok, onerror: no })));
let ready;
const write = async () => {
  await (ready ??= Promise.all(["/lib.js", "/pages.js"].map(script))).catch(() => {}); // without them the name keeps the size it has
  const title = field.value.trim() || still, fit = globalThis.nameFit?.(title);
  name.textContent = title;
  if (fit) name.style.setProperty("--w", fit.narrow ?? 9);
};
field.addEventListener("focus", () => write(), { once: true });
field.addEventListener("input", write);
const place = () => { $("#cover-parish").textContent = $("input:checked").value; };
box.addEventListener("change", e => { if (e.target.type === "radio") place(); });
// Going back, the browser puts both answers back without saying so.
place(); if (field.value) write();
