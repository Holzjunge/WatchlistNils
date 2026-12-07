// Minimal DOM for unit tests of modules that build elements via ui.js el() (no layout, no events bubbling).
class FakeNode {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.className = "";
    this.textContent = "";
    this.parent = null;
    this.hidden = false;
    this.dataset = {};
    this.style = { props: {}, setProperty(k, v) { this.props[k] = v; } };
  }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  append(...nodes) {
    for (const n of nodes) {
      if (typeof n === "string") { this.textContent += n; continue; }
      n.parent = this;
      this.children.push(n);
    }
  }
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  click() { for (const fn of this.listeners.click || []) fn({ target: this }); }
}

/** Installs globalThis.document with the given element ids. → {byId: Map} */
export function installFakeDom(ids = []) {
  const byId = new Map(ids.map((id) => [id, new FakeNode("div")]));
  globalThis.document = {
    createElement: (tag) => new FakeNode(tag),
    getElementById: (id) => byId.get(id) ?? null,
  };
  return { byId };
}
