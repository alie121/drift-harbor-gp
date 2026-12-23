// menus.js — DOM menu panels: title, mode select, kart select, options, pause and
// results. Keyboard (arrows + Enter, Esc back) and mouse both work.
export class Menus {
  constructor(root, audio) {
    this.root = root;
    this.audio = audio;
    this.buttons = [];
    this.selected = 0;
    this.onBack = null;
    window.addEventListener("keydown", (e) => this.onKey(e));
  }

  clear() {
    this.root.innerHTML = "";
    this.buttons = [];
    this.onBack = null;
  }

  panel(html) {
    this.clear();
    const div = document.createElement("div");
    div.className = "panel";
    div.innerHTML = html;
    this.root.appendChild(div);
    return div;
  }

  /** Render a list of buttons into a container; items: {label, sub, action}. */
  buttonList(container, items, onBack = null, append = false) {
    const list = document.createElement("div");
    list.className = "menu-list";
    container.appendChild(list);
    const offset = append ? this.buttons.length : 0;
    const made = items.map((item, i) => {
      const btn = document.createElement("button");
      btn.className = "menu-btn";
      btn.innerHTML = item.sub
        ? `${item.label}<span class="btn-sub">${item.sub}</span>`
        : item.label;
      btn.addEventListener("click", () => {
        this.audio?.unlock();
        this.audio?.click();
        item.action();
      });
      btn.addEventListener("mouseenter", () => this.select(offset + i));
      list.appendChild(btn);
      return { el: btn, action: item.action };
    });
    this.buttons = append ? [...this.buttons, ...made] : made;
    this.onBack = onBack;
    this.select(offset);
  }

  /** Register an extra clickable card (cup/track scope cards) for keyboard nav. */
  register(el, action) {
    const index = this.buttons.length;
    el.addEventListener("click", () => {
      this.audio?.unlock();
      this.audio?.click();
      action();
    });
    el.addEventListener("mouseenter", () => this.select(index));
    this.buttons.push({ el, action });
  }

  select(i) {
    this.selected = i;
    this.buttons.forEach((b, k) => b.el.classList.toggle("selected", k === i));
  }

  onKey(e) {
    if (!this.buttons.length && !this.onBack) return;
    if (e.repeat) return; // one press, one menu action
    if (e.code === "ArrowDown" || e.code === "KeyS") {
      this.select((this.selected + 1) % this.buttons.length);
    } else if (e.code === "ArrowUp" || e.code === "KeyW") {
      this.select((this.selected - 1 + this.buttons.length) % this.buttons.length);
    } else if (e.code === "Enter" || e.code === "Space") {
      const btn = this.buttons[this.selected];
      if (btn) {
        this.audio?.unlock();
        this.audio?.click();
        btn.action();
      }
    } else if ((e.code === "Escape" || e.code === "Backspace") && this.onBack) {
      this.onBack();
    }
  }
}
