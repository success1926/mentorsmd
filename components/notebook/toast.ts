// One short message at the bottom of the screen: toast("Saved"), toast("Couldn't save.", { error: true }), or with one
// button: toast("Deleted", { action: { label: "Undo", onClick: putBack } }). Styles are in notebook.css.
export type ToastOptions = { error?: boolean; ms?: number; action?: { label: string; onClick: () => void | Promise<void> } };

let holder: HTMLDivElement | null = null;

export function toast(message: string, opts: ToastOptions = {}) {
  if (typeof document === "undefined") return;
  if (!holder?.isConnected) {
    holder = document.createElement("div");
    holder.className = "nb-toasts";
    holder.setAttribute("role", "status");
    holder.setAttribute("aria-live", "polite");
    document.body.append(holder);
  }
  const item = document.createElement("div");
  item.className = `nb-toast${opts.error ? " err" : ""}`;
  const text = document.createElement("span");
  text.textContent = message;
  item.append(text);
  const close = () => {
    item.classList.add("out");
    window.setTimeout(() => item.remove(), 220);
  };
  if (opts.action) {
    const { label, onClick } = opts.action;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = label;
    btn.addEventListener("click", () => { btn.disabled = true; close(); void onClick(); }, { once: true });
    item.append(btn);
  }
  while (holder.childElementCount >= 3) holder.firstElementChild?.remove();
  holder.append(item);
  window.setTimeout(close, opts.ms ?? (opts.action ? 8000 : opts.error ? 4500 : 2600));
}
