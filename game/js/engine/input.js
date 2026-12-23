// input.js — keyboard state with rebindable actions. The race is fully playable on
// keyboard alone; menus also accept mouse clicks (handled in ui/menus.js).
export const DEFAULT_KEYS = {
  accelerate: ["ArrowUp", "KeyW"],
  brake: ["ArrowDown", "KeyS"],
  left: ["ArrowLeft", "KeyA"],
  right: ["ArrowRight", "KeyD"],
  drift: ["ShiftLeft", "ShiftRight", "Space"],
  item: ["ControlLeft", "ControlRight", "KeyE"],
  camera: ["KeyC"],
  pause: ["Escape", "KeyP"],
};

export class Input {
  constructor(bindings) {
    this.bindings = bindings; // action -> [code, code]
    this.down = new Set();
    this.pressed = new Set(); // edge-triggered, cleared each frame by the game
    window.addEventListener("keydown", (e) => {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat) {
        this.down.add(e.code);
        this.pressed.add(e.code);
        if (this.capture) {
          const cb = this.capture;
          this.capture = null;
          cb(e.code);
        }
      }
    });
    window.addEventListener("keyup", (e) => this.down.delete(e.code));
    window.addEventListener("blur", () => this.down.clear());
  }

  held(action) {
    return (this.bindings[action] || []).some((c) => this.down.has(c));
  }
  tapped(action) {
    return (this.bindings[action] || []).some((c) => this.pressed.has(c));
  }
  /** Raw steering axis -1..1 (left is -1). */
  steerAxis() {
    return (this.held("right") ? 1 : 0) - (this.held("left") ? 1 : 0);
  }
  endFrame() {
    this.pressed.clear();
  }
  /** Rebind an action: the next key pressed becomes its primary binding. */
  captureNextKey(cb) {
    this.capture = cb;
  }
}
