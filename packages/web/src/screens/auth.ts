import { api, ApiError, session } from "../api";
import { h } from "../dom";
import { generateAccountKey, groupKey, normaliseKey } from "../keys";
import { copyText, download, errText } from "../ui";

type Tab = "in" | "register" | "reset";

/** Sign in, register with an invite key (the account key is generated here and never leaves the browser except as a hash) or reset a lost key. */
export function authScreen(onAuthed: () => void): HTMLElement {
  const root = h("div", { class: "card", style: "max-width:520px;margin:2rem auto" });
  let tab: Tab = "in";
  let key = generateAccountKey();
  const render = () => {
    const msg = h("p", { class: "err", role: "alert" });
    const tabs = h("div", { class: "tabs" }, ([["in", "Sign in"], ["register", "Register"], ["reset", "Lost key"]] as [Tab, string][]).map(([t, l]) => h("button", { class: tab === t ? "on" : "", on: { click: () => { tab = t; key = generateAccountKey(); render(); } } }, l)));
    const field = (label: string, name: string, extra: Record<string, unknown> = {}) => h("label", { class: "field" }, h("span", null, label), h("input", { name, autocomplete: "off", autocapitalize: "off", spellcheck: false, ...extra }));
    const val = (form: HTMLElement, n: string) => (form.querySelector(`[name=${n}]`) as HTMLInputElement).value.trim();
    const run = (fn: () => Promise<{ token: string }>) => fn().then((r) => { session.set(r.token); onAuthed(); }, (e) => { msg.textContent = e instanceof ApiError && e.code === "BAD_LOGIN" ? "Wrong username or account key." : errText(e); });

    let body: HTMLElement;
    if (tab === "in") {
      const form = h("form", { class: "stack", on: { submit: (e) => { e.preventDefault(); void run(() => api("/api/login", { username: val(form, "username"), key: normaliseKey(val(form, "key")) }, { token: null })); } } },
        field("Username", "username", { autocomplete: "username" }), field("Account key", "key", { type: "password", autocomplete: "current-password", placeholder: "XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-X" }), h("button", { class: "primary", type: "submit" }, "Sign in"), msg);
      body = form;
    } else if (tab === "register") {
      const saved = h("input", { type: "checkbox", name: "saved" });
      const form = h("form", { class: "stack", on: { submit: (e) => { e.preventDefault(); if (!(saved as HTMLInputElement).checked) { msg.textContent = "Please confirm that you have saved your account key."; return; } void run(() => api("/api/register", { invite: val(form, "invite"), username: val(form, "username"), key }, { token: null })); } } },
        field("Invite key", "invite", { placeholder: "XXXXX-XXXXX-XXXXX-XXXXX" }), field("Choose a username", "username", { autocomplete: "username" }),
        h("div", null, h("div", { class: "muted small" }, "Your account key is your password. It was made in your browser; we only store a fingerprint of it, so it cannot be recovered. Save it now."),
          h("div", { class: "keybox mono", style: "margin:.4rem 0" }, groupKey(key)),
          h("div", { class: "row" }, h("button", { type: "button", on: { click: async (e) => { (e.target as HTMLElement).textContent = (await copyText(groupKey(key))) ? "Copied" : "Copy failed"; } } }, "Copy"),
            h("button", { type: "button", on: { click: () => download("swingometer-account-key.txt", `Swingometer account key: ${groupKey(key)}\n`) } }, "Download as a file"))),
        h("label", { class: "row" }, saved, "I have saved my account key somewhere safe"), h("button", { class: "primary", type: "submit" }, "Create account"), msg);
      body = form;
    } else {
      const form = h("form", { class: "stack", on: { submit: (e) => { e.preventDefault(); void run(() => api("/api/reset", { code: val(form, "code"), username: val(form, "username"), key }, { token: null })); } } },
        h("p", { class: "muted small" }, "Ask the administrator for a reset code, then choose a new account key."),
        field("Reset code", "code"), field("Username", "username"),
        h("div", null, h("div", { class: "keybox mono" }, groupKey(key)), h("button", { type: "button", style: "margin-top:.4rem", on: { click: () => download("swingometer-account-key.txt", `Swingometer account key: ${groupKey(key)}\n`) } }, "Download the new key")),
        h("button", { class: "primary", type: "submit" }, "Set new key and sign in"), msg);
      body = form;
    }
    root.replaceChildren(h("h1", null, "Swingometer"), tabs, body);
  };
  render();
  return root;
}
