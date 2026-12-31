/** Layout positions stay put while the time steps aside for the history. */
export function middleOf(main: HTMLElement) {
  return [
    ...main.querySelectorAll<HTMLElement>(
      ':scope > :is(output[data-part="time"], [data-part="entry"], [data-part="stats"])',
    ),
  ];
}

/** A wide time or an average may reach the picture in the lower left.
 * For each, the drawing can stand either below it or to its left. */
export function pictureRoom(
  picture: HTMLElement,
  middle: HTMLElement[],
  shift = 0,
) {
  const bottom = picture.offsetTop + picture.offsetHeight;
  const aspect = picture.offsetWidth / picture.offsetHeight;
  if (!aspect) return;
  let room = Infinity;
  for (const part of middle) {
    // In a narrow window the drawing has a row of its own above the time.
    if (!part.offsetWidth || part.offsetTop >= bottom) continue;
    const left = (part.offsetLeft + shift - picture.offsetLeft - 12) / aspect;
    const below = bottom - part.offsetTop - part.offsetHeight - 12;
    room = Math.min(room, Math.max(left, below));
  }
  return Number.isFinite(room) ? Math.max(0, Math.floor(room)) : undefined;
}
