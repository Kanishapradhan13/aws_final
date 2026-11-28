/** The sound and browser notification for a Ready order. */
let audio = null;

/** Browsers only allow sound after a tap or key press, so set up audio on the first one. */
export function unlockAudio() {
  const unlock = () => {
    audio ??= new AudioContext();
    audio.resume();
  };
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, unlock);
}

/** Two short beeps made with WebAudio. */
export function beep() {
  if (!audio || audio.state !== 'running') return;
  for (const offset of [0, 0.25]) {
    const start = audio.currentTime + offset;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = 880;
    volume.gain.setValueAtTime(0.25, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.2);
  }
}

export function askToNotify() {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
}

/** Only used when the tab is in the background; otherwise the banner is enough. */
export function notify(title, body, tag) {
  if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    new Notification(title, { body, tag });
  } catch {
    // Some mobile browsers only allow notifications from a service worker.
  }
}
