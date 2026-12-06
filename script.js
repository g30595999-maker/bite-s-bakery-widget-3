const flipper = document.getElementById("flipper");
const playButton = document.getElementById("screenPlayButton");
const loopButton = document.getElementById("screenLoopButton");
const trackName = document.getElementById("trackName");
const statusText = document.getElementById("statusText");
const statusDot = document.getElementById("statusDot");
const reelLeft = document.getElementById("reelLeft");
const reelRight = document.getElementById("reelRight");
const reelLeftRotor = reelLeft.querySelector(".reel-rotor");
const reelRightRotor = reelRight.querySelector(".reel-rotor");
const faceA = document.querySelector(".face-a");
const faceB = document.querySelector(".face-b");
const flipButton = document.getElementById("flipButton");
const backFlipButton = document.getElementById("backFlipButton");
const playerFrame = document.getElementById("playerFrame");
const progressBar = document.getElementById("trackProgress");
const progressFill = document.getElementById("trackProgressFill");
const durationLabel = document.getElementById("trackDuration");

// Owner-controlled setting: the public widget always uses this recording.
const FIXED_VIDEO_ID = "WT8ApSKqs7Q";

let loopEnabled = false;
let player = null;
let playerReady = false;
let isPlaying = false;
let playWhenReady = false;
let progressTimer = null;
let durationPollTimer = null;
let durationPollAttempts = 0;

// Reel motion uses a small speed ramp so playback feels mechanical rather than
// switching abruptly between stationary and full-speed rotation.
const motionPreference = window.matchMedia?.("(prefers-reduced-motion: reduce)") || { matches: false };
let reelFrame = null;
let reelLastFrameTime = 0;
let reelLeftAngle = 0;
let reelRightAngle = 0;
let reelSpeed = 0;
let reelSpeedFrom = 0;
let reelSpeedTarget = 0;
let reelRampStartedAt = 0;
let reelRampDuration = 0;
let reelRampActive = false;

function setLoop(enabled) {
  loopEnabled = Boolean(enabled);
  loopButton.setAttribute("aria-pressed", String(loopEnabled));
  loopButton.setAttribute("aria-label", loopEnabled ? "Repeat on" : "Repeat off");
  loopButton.title = loopEnabled ? "Repeat on" : "Repeat off";
  try { localStorage.setItem("bb-cassette-loop", String(loopEnabled)); } catch (_) {}
}

loopButton.addEventListener("click", () => setLoop(!loopEnabled));

function readReelSpeed(now) {
  if (!reelRampActive) return reelSpeed;
  const progress = Math.min(1, Math.max(0, (now - reelRampStartedAt) / reelRampDuration));
  // Accelerate with a confident ease-out; coast down more gradually on pause.
  const eased = reelSpeedTarget > reelSpeedFrom
    ? 1 - Math.pow(1 - progress, 3)
    : Math.pow(progress, 3);
  reelSpeed = reelSpeedFrom + (reelSpeedTarget - reelSpeedFrom) * eased;
  if (progress >= 1) {
    reelSpeed = reelSpeedTarget;
    reelRampActive = false;
  }
  return reelSpeed;
}

function animateReels(now) {
  const deltaSeconds = Math.min(0.05, Math.max(0, (now - reelLastFrameTime) / 1000));
  reelLastFrameTime = now;
  const speed = readReelSpeed(now);
  const degrees = (360 / 4.2) * speed * deltaSeconds;
  reelLeftAngle = (reelLeftAngle + degrees) % 360;
  reelRightAngle = (reelRightAngle - degrees) % 360;
  reelLeftRotor.style.transform = `rotate(${reelLeftAngle}deg)`;
  reelRightRotor.style.transform = `rotate(${reelRightAngle}deg)`;

  if (reelRampActive || reelSpeedTarget > 0) {
    reelFrame = window.requestAnimationFrame(animateReels);
  } else {
    reelSpeed = 0;
    reelFrame = null;
  }
}

function setReelMotion(playing) {
  if (motionPreference.matches) return;
  const now = performance.now();
  const currentSpeed = readReelSpeed(now);
  reelSpeedFrom = currentSpeed;
  reelSpeedTarget = playing ? 1 : 0;
  reelRampStartedAt = now;
  reelRampDuration = playing ? 720 : 1100;
  reelRampActive = Math.abs(reelSpeedTarget - reelSpeedFrom) > 0.001;

  if (reelFrame === null && (reelRampActive || reelSpeedTarget > 0)) {
    reelLastFrameTime = now;
    reelFrame = window.requestAnimationFrame(animateReels);
  }
}

if (motionPreference.addEventListener) {
  motionPreference.addEventListener("change", event => {
    if (event.matches && reelFrame !== null) {
      window.cancelAnimationFrame(reelFrame);
      reelFrame = null;
      reelRampActive = false;
      reelSpeed = 0;
      reelSpeedTarget = 0;
      reelLeftRotor.style.transform = "";
      reelRightRotor.style.transform = "";
    }
  });
}

function setStatus(message, playing = false) {
  statusText.textContent = message;
  statusDot.classList.toggle("playing", playing);
  reelLeft.classList.toggle("spinning", playing);
  reelRight.classList.toggle("spinning", playing);
  setReelMotion(playing);
  playButton.textContent = playing ? "Ⅱ" : "▶";
  playButton.setAttribute("aria-label", playing ? "Pause" : "Play");
}

function formatTrackTime(seconds, rounding = "floor") {
  if (!Number.isFinite(seconds) || seconds < 0) return "--:--";
  // Countdown uses ceiling so the display starts at the full runtime and changes
  // only after a complete second has elapsed.
  const wholeSeconds = rounding === "ceil" ? Math.ceil(seconds) : rounding === "nearest" ? Math.round(seconds) : Math.floor(seconds);
  const minutes = Math.floor(wholeSeconds / 60);
  const remainder = String(wholeSeconds % 60).padStart(2, "0");
  return `${minutes}:${remainder}`;
}

function updateTrackProgress() {
  if (!player || !playerReady || !progressFill || !progressBar) return;
  let duration = 0;
  let current = 0;
  try {
    duration = Number(player.getDuration()) || 0;
    current = Number(player.getCurrentTime()) || 0;
  } catch (_) {}

  if (duration <= 0) {
    progressFill.style.width = "0%";
    progressBar.setAttribute("aria-valuenow", "0");
    progressBar.setAttribute("aria-valuetext", "Track length unavailable");
    progressBar.setAttribute("aria-disabled", "true");
    if (durationLabel) durationLabel.textContent = "--:--";
    return;
  }

  const boundedCurrent = Math.min(duration, Math.max(0, current));
  const percentage = Math.min(100, Math.max(0, (boundedCurrent / duration) * 100));
  progressFill.style.width = `${percentage}%`;
  progressBar.setAttribute("aria-disabled", "false");
  progressBar.setAttribute("aria-valuenow", String(Math.round(percentage)));
  progressBar.setAttribute("aria-valuetext", `${formatTrackTime(boundedCurrent)} of ${formatTrackTime(duration, "nearest")}`);
  const remaining = Math.max(0, duration - boundedCurrent);
  if (durationLabel) {
    durationLabel.textContent = formatTrackTime(remaining, "ceil");
    durationLabel.title = `Remaining time · total runtime ${formatTrackTime(duration, "ceil")}`;
  }
}


function getTrackDuration() {
  if (!player || !playerReady) return 0;
  try { return Number(player.getDuration()) || 0; } catch (_) { return 0; }
}

function showSeekPreview(fraction) {
  const duration = getTrackDuration();
  if (duration <= 0) return;
  const bounded = Math.min(1, Math.max(0, fraction));
  const percentage = bounded * 100;
  const previewTime = duration * bounded;
  progressFill.style.width = `${percentage}%`;
  progressBar.setAttribute("aria-valuenow", String(Math.round(percentage)));
  progressBar.setAttribute("aria-valuetext", `${formatTrackTime(previewTime)} of ${formatTrackTime(duration, "nearest")}`);
}

function seekToFraction(fraction) {
  const duration = getTrackDuration();
  if (duration <= 0) return false;
  const bounded = Math.min(1, Math.max(0, fraction));
  try {
    player.seekTo(duration * bounded, true);
    showSeekPreview(bounded);
    return true;
  } catch (_) {
    updateTrackProgress();
    return false;
  }
}

function fractionFromPointer(event) {
  const bounds = progressBar.getBoundingClientRect();
  if (!bounds.width) return 0;
  return Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
}

let progressPointerId = null;
let pendingSeekFraction = null;
progressBar.addEventListener("pointerdown", event => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  if (getTrackDuration() <= 0) return;
  progressPointerId = event.pointerId;
  pendingSeekFraction = fractionFromPointer(event);
  progressBar.classList.add("seeking");
  progressBar.focus({ preventScroll: true });
  try { progressBar.setPointerCapture(event.pointerId); } catch (_) {}
  showSeekPreview(pendingSeekFraction);
  event.preventDefault();
});

progressBar.addEventListener("pointermove", event => {
  if (progressPointerId !== event.pointerId) return;
  pendingSeekFraction = fractionFromPointer(event);
  showSeekPreview(pendingSeekFraction);
});

function finishProgressPointer(event, shouldSeek) {
  if (progressPointerId !== event.pointerId) return;
  if (shouldSeek && pendingSeekFraction !== null) seekToFraction(pendingSeekFraction);
  else updateTrackProgress();
  try { progressBar.releasePointerCapture(event.pointerId); } catch (_) {}
  progressBar.classList.remove("seeking");
  progressPointerId = null;
  pendingSeekFraction = null;
}

progressBar.addEventListener("pointerup", event => finishProgressPointer(event, true));
progressBar.addEventListener("pointercancel", event => finishProgressPointer(event, false));
progressBar.addEventListener("lostpointercapture", event => {
  if (progressPointerId === event.pointerId) finishProgressPointer(event, false);
});

progressBar.addEventListener("keydown", event => {
  const duration = getTrackDuration();
  if (duration <= 0) return;
  let target = null;
  const current = (() => { try { return Number(player.getCurrentTime()) || 0; } catch (_) { return 0; } })();
  const step = event.shiftKey ? 15 : 5;
  if (event.key === "ArrowLeft") target = current - step;
  else if (event.key === "ArrowRight") target = current + step;
  else if (event.key === "PageDown") target = current - Math.max(step, duration * 0.1);
  else if (event.key === "PageUp") target = current + Math.max(step, duration * 0.1);
  else if (event.key === "Home") target = 0;
  else if (event.key === "End") target = duration;
  else return;
  event.preventDefault();
  seekToFraction(target / duration);
});

function startDurationDiscovery() {
  if (durationPollTimer !== null) window.clearInterval(durationPollTimer);
  durationPollAttempts = 0;
  updateTrackProgress();
  durationPollTimer = window.setInterval(() => {
    durationPollAttempts += 1;
    updateTrackProgress();

    let duration = 0;
    try { duration = Number(player?.getDuration?.()) || 0; } catch (_) {}
    // YouTube may expose metadata slightly after onReady; keep checking without requiring playback.
    if (duration > 0 || durationPollAttempts >= 60) {
      window.clearInterval(durationPollTimer);
      durationPollTimer = null;
    }
  }, 500);
}

function startProgressClock() {
  updateTrackProgress();
  if (progressTimer !== null) return;
  progressTimer = window.setInterval(updateTrackProgress, 250);
}

function stopProgressClock() {
  if (progressTimer !== null) {
    window.clearInterval(progressTimer);
    progressTimer = null;
  }
  updateTrackProgress();
}

function refreshTrackName() {
  if (!trackName) return;
  let actualTitle = "";
  try { actualTitle = player?.getVideoData?.().title?.trim() || ""; } catch (_) {}
  trackName.textContent = "WUTHERING WAVES - FRIEND OLD AND NEW (ORIGINAL GAME SOUNDTRACK)";
  trackName.title = "Wuthering Waves - Friend Old And New (Original Game Soundtrack)";
}

function loadYouTubeAPI() {
  if (window.YT && window.YT.Player) return Promise.resolve();
  return new Promise(resolve => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof previous === "function") previous();
      resolve();
    };
    if (!document.querySelector('script[data-youtube-api]')) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      tag.dataset.youtubeApi = "true";
      document.head.appendChild(tag);
    }
  });
}

function createPlayer(videoId) {
  if (!window.YT || !window.YT.Player) return;
  if (player) return;

  player = new YT.Player(playerFrame, {
    height: "1",
    width: "1",
    videoId,
    playerVars: { autoplay: 0, controls: 0, playsinline: 1, rel: 0 },
    events: {
      onReady: () => {
        playerReady = true;
        refreshTrackName();
        startDurationDiscovery();
        if (playWhenReady) {
          playWhenReady = false;
          player.playVideo();
        } else {
          setStatus("READY WHEN YOU ARE");
        }
      },
      onStateChange: event => {
        refreshTrackName();
        if (event.data === YT.PlayerState.CUED || event.data === YT.PlayerState.BUFFERING) {
          startDurationDiscovery();
        }
        if (event.data === YT.PlayerState.PLAYING) {
          isPlaying = true;
          setStatus("PLAYING WELCOME BACK", true);
          startProgressClock();
        }
        if (event.data === YT.PlayerState.PAUSED) {
          isPlaying = false;
          setStatus("PAUSED");
          stopProgressClock();
        }
        if (event.data === YT.PlayerState.ENDED) {
          if (loopEnabled) {
            player.seekTo(0, true);
            player.playVideo();
            setStatus("REPEATING WELCOME BACK", true);
            startProgressClock();
          } else {
            isPlaying = false;
            setStatus("END OF SIDE A");
            stopProgressClock();
          }
        }
      },
      onError: () => {
        isPlaying = false;
        playWhenReady = false;
        setStatus("VIDEO CAN'T BE EMBEDDED");
      }
    }
  });
}

async function ensurePlayer() {
  if (player) return true;
  trackName.textContent = "LOADING TRACK…";
  await loadYouTubeAPI();
  createPlayer(FIXED_VIDEO_ID);
  return true;
}

playButton.addEventListener("click", async () => {
  if (player && playerReady && isPlaying) {
    player.pauseVideo();
    return;
  }
  await ensurePlayer();
  if (playerReady) {
    player.playVideo();
  } else {
    playWhenReady = true;
    setStatus("LOADING TAPE…");
  }
});

// The two visible tape reels are tactile play/pause controls as well as playback indicators.
[reelLeft, reelRight].forEach(reel => {
  const togglePlayback = () => playButton.click();
  reel.addEventListener("click", togglePlayback);
  reel.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      togglePlayback();
    }
  });
});

document.getElementById("screenRestartButton").addEventListener("click", () => {
  if (player && playerReady) {
    player.seekTo(0, true);
    updateTrackProgress();
  }
  setStatus("BACK TO THE BEGINNING", isPlaying);
});

document.getElementById("screenForwardButton").addEventListener("click", () => {
  if (player && playerReady) {
    player.seekTo(Math.max(0, player.getCurrentTime() + 10), true);
    updateTrackProgress();
  }
  setStatus("SKIPPED FORWARD 10 SECONDS", isPlaying);
});

function setCassetteSide(showBack) {
  flipper.classList.toggle("flipped", showBack);
  faceA.setAttribute("aria-hidden", String(showBack));
  faceB.setAttribute("aria-hidden", String(!showBack));
  faceA.inert = showBack;
  faceB.inert = !showBack;
  flipButton.setAttribute("aria-label", showBack ? "Cassette turned to Side B" : "Flip cassette to Side B");
}

flipButton.addEventListener("click", () => setCassetteSide(true));
backFlipButton.addEventListener("click", () => setCassetteSide(false));
flipper.addEventListener("transitionend", event => {
  if (event.propertyName !== "transform") return;
  if (flipper.classList.contains("flipped")) {
    backFlipButton.focus({ preventScroll: true });
  } else {
    flipButton.focus({ preventScroll: true });
  }
});

// Playback preference only. The track, dedication, and appearance are no longer visitor-editable.
try {
  const savedLoop = localStorage.getItem("bb-cassette-loop");
  setLoop(savedLoop === "true");
} catch (_) {}

// Initialize the fixed, off-canvas YouTube player on page load so its real duration
// can populate the LCD before a visitor presses Play. Autoplay remains disabled.
ensurePlayer().catch(() => setStatus("PLAYER UNAVAILABLE"));
