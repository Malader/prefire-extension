const timeline = document.querySelector("input")!;
const play = document.querySelector<HTMLButtonElement>("#play")!;
const clock = document.querySelector("output")!;
const sides = document.querySelectorAll<HTMLButtonElement>("[data-side]");

// All positions come from the paths in this document. The slider sets their visible length.
const trails = Array.from(document.querySelectorAll<SVGPathElement>(".trails path"), (path) => {
  const marker = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  marker.setAttribute("r", "10");
  path.parentElement!.append(marker);
  return { path, marker, length: path.getTotalLength() };
});

let timer: number | undefined;

function draw(): void {
  clock.value = "0:" + timeline.value.padStart(2, "0");
  const seconds = timeline.valueAsNumber;
  const duration = Number(timeline.max);
  for (const { path, marker, length } of trails) {
    const distance = (length * seconds) / duration;
    const point = path.getPointAtLength(distance);
    path.style.strokeDasharray = `${distance} ${length}`;
    marker.setAttribute("cx", String(point.x));
    marker.setAttribute("cy", String(point.y));
  }
}

function showSide(selected: HTMLButtonElement): void {
  for (const button of sides) {
    const visible = selected === button;
    button.setAttribute("aria-pressed", String(visible));
    document.getElementById(button.dataset.side!)!.style.visibility = visible ? "visible" : "hidden";
  }
}

function pause(): void {
  window.clearInterval(timer);
  timer = undefined;
  play.classList.remove("playing");
  play.setAttribute("aria-label", "Play");
}

for (const button of sides) {
  button.addEventListener("click", () => showSide(button));
}
timeline.addEventListener("input", draw);
play.addEventListener("click", () => {
  if (timer !== undefined) return pause();
  if (timeline.value === timeline.max) timeline.value = timeline.min;
  play.classList.add("playing");
  play.setAttribute("aria-label", "Pause");
  draw();
  timer = window.setInterval(() => {
    timeline.stepUp();
    draw();
    if (timeline.value === timeline.max) pause();
  }, 1000);
});
window.addEventListener("pagehide", pause);
showSide(sides[0]);
draw();
