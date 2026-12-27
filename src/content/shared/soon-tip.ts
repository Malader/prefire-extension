export function attachSoonTip(target: HTMLElement, host: HTMLElement, text: string): void {
  const show = (): void => {
    let tip = host.querySelector<HTMLElement>(".soon-tip");
    if (!tip) {
      tip = document.createElement("div");
      tip.className = "soon-tip";
      host.appendChild(tip);
    }
    tip.textContent = text;

    const tr = target.getBoundingClientRect();
    const hr = host.getBoundingClientRect();
    tip.style.top = `${Math.round(tr.bottom - hr.top + host.scrollTop + 6)}px`;
    tip.classList.add("show");

    const half = tip.offsetWidth / 2 + 6;
    const center = tr.left - hr.left + tr.width / 2;
    const clamped = Math.max(half, Math.min(center, host.clientWidth - half));
    tip.style.left = `${Math.round(clamped)}px`;
  };

  const hide = (): void => {
    host.querySelector<HTMLElement>(".soon-tip")?.classList.remove("show");
  };
  target.addEventListener("mouseenter", show);
  target.addEventListener("mouseleave", hide);
  target.addEventListener("focus", show);
  target.addEventListener("blur", hide);
}
