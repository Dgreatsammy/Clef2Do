// Lets "Back to top" win over the playback follow-scroll (D-063). Without it the next beat would scroll
// the page straight back to the sounding cell. Following resumes once a sounding cell is in view again.
let paused = false;

export function pauseFollowScroll(): void {
  paused = true;
}

/** True while following is paused. A sounding cell that is in view ends the pause. */
export function followScrollPaused(cellInView: boolean): boolean {
  if (paused && cellInView) paused = false;
  return paused;
}
