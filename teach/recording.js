export function mountRecording(host, { role, send, callAudio, publish, authorize }) {
  const teacher = role === "teacher";
  host.hidden = true;
  host.innerHTML = teacher ? `
    <strong>Class recording</strong>
    <button type="button" data-request>Request permission</button>
    <button type="button" data-start disabled>Record this classroom tab</button>
    <button type="button" data-stop disabled>Stop recording</button>
    <button type="button" data-upload hidden>Publish replay</button>
    <button type="button" data-discard hidden>Discard recording</button>
    <video data-preview controls playsinline hidden></video>
    <a data-replay target="_blank" rel="noopener noreferrer" hidden>Open protected replay</a>
    <p role="status"></p>` : `
    <strong>Class recording</strong>
    <button type="button" data-allow>Allow recording</button>
    <button type="button" data-deny>Decline recording</button>
    <p role="status"></p>`;
  const find = selector => host.querySelector(selector);
  const status = text => { find("[role=status]").textContent = text; };
  let consent, recorder, tracks = [], context, cleanupMic, capturePending, reviewURL, blob, publishPending;
  let recording = false;
  let enabled = false;
  const handle = crypto.randomUUID();
  function release() {
    cleanupMic?.();
    cleanupMic = undefined;
    tracks.forEach(track => track.stop());
    tracks = [];
    context?.close().catch(() => {});
    context = undefined;
  }
  function resetReview() {
    if (reviewURL) URL.revokeObjectURL(reviewURL);
    blob = reviewURL = undefined;
    if (teacher) {
      find("[data-preview]").removeAttribute("src");
      for (const name of ["preview", "upload", "discard"]) find(`[data-${name}]`).hidden = true;
    }
  }
  function stop() {
    if (recorder?.state === "recording") recorder.stop();
    recording = false;
    document.body.classList.remove("tc-recording");
    release();
    if (teacher) find("[data-stop]").disabled = true;
    if (consent?.allowed) status("Recording stopped. Review the video before publishing.");
    sync();
  }
  function sync() {
    if (teacher && consent) send({ request: consent.id, recording });
    if (!teacher && consent && typeof consent.allowed === "boolean") send({ request: consent.id, allowed: consent.allowed });
  }
  function disconnected() {
    if (teacher) {
      consent = undefined;
      find("[data-start]").disabled = true;
      if (recording || capturePending) {
        stop();
        status("Capture stopped because the student seat disconnected. Request consent again to resume.");
      }
    } else {
      consent = undefined;
      host.hidden = true;
    }
  }
  function receive(value) {
    if (typeof value?.request !== "string" || value.request.length !== 36) return;
    if (teacher && consent?.id === value.request && typeof value.allowed === "boolean") {
      if (consent.allowed === value.allowed) return;
      consent.allowed = value.allowed;
      find("[data-start]").disabled = !value.allowed || recording || Boolean(blob);
      if (!value.allowed && (recording || capturePending)) stop();
      status(value.allowed ? "Student consent received. Confirm any required guardian permission before recording."
        : "The student declined or withdrew permission.");
    } else if (!teacher && typeof value.recording === "boolean") {
      host.hidden = false;
      if (consent?.id !== value.request) consent = { id: value.request };
      status(value.recording ? "Recording is on. Decline to stop it."
        : consent.allowed === true ? "Recording permission granted. You can withdraw it at any time."
          : consent.allowed === false ? "Recording permission declined."
            : "Your teacher is asking to capture this classroom tab, visible teaching materials, and call audio. Authorized recipients can replay the lesson for 24 hours. You can decline or stop capture at any time.");
    }
  }
  if (teacher) {
    find("[data-request]").onclick = () => {
      if (!enabled || !authorize()) return status("Unlock recording in Lesson services first.");
      if (recording || capturePending || blob || !find("[data-replay]").hidden) return;
      consent = { id: crypto.randomUUID() };
      find("[data-start]").disabled = true;
      status("Waiting for student consent.");
      sync();
    };
    find("[data-start]").onclick = async () => {
      if (!consent?.allowed || capturePending || recording || blob || !authorize()) return;
      if (!window.confirm("Confirm that you have permission to record this lesson, including guardian permission where required.")) return;
      if (!navigator.mediaDevices?.setCaptureHandleConfig || !window.MediaRecorder?.isTypeSupported("video/webm;codecs=vp8,opus")) {
        return status("Use a desktop Chromium browser with tab capture.");
      }
      const permission = consent;
      capturePending = true;
      find("[data-start]").disabled = true;
      const chunks = [];
      let size = 0;
      try {
        navigator.mediaDevices.setCaptureHandleConfig({ handle, exposeOrigin: true, permittedOrigins: [location.origin] });
        const display = await navigator.mediaDevices.getDisplayMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 12, max: 16 } },
          audio: false, preferCurrentTab: true, surfaceSwitching: "exclude", systemAudio: "exclude",
        });
        tracks = display.getTracks();
        const video = display.getVideoTracks()[0];
        if (video?.getCaptureHandle?.()?.handle !== handle) {
          throw Error("Select this classroom tab. Capture stopped because the selected surface could not be confirmed.");
        }
        if (permission !== consent || !consent.allowed) throw Error("Student permission changed. Request permission again.");
        context = new AudioContext();
        await context.resume();
        if (permission !== consent || !consent.allowed) throw Error("Student permission changed. Request permission again.");
        const mix = context.createMediaStreamDestination();
        const compressor = context.createDynamicsCompressor();
        compressor.connect(mix);
        const sources = new Map();
        const updateAudio = () => {
          if (!context) return;
          const live = new Set(callAudio().filter(track => track?.readyState === "live"));
          for (const [track, source] of sources) {
            if (live.has(track)) continue;
            source.disconnect();
            sources.delete(track);
          }
          for (const track of live) {
            if (sources.has(track)) continue;
            const source = context.createMediaStreamSource(new MediaStream([track]));
            source.connect(compressor);
            sources.set(track, source);
          }
        };
        updateAudio();
        const timer = setInterval(updateAudio, 150);
        cleanupMic = () => clearInterval(timer);
        const mixed = mix.stream.getAudioTracks()[0];
        tracks.push(mixed);
        const next = new MediaRecorder(new MediaStream([video, mixed]), {
          mimeType: "video/webm;codecs=vp8,opus", videoBitsPerSecond: 360_000, audioBitsPerSecond: 48_000,
        });
        recorder = next;
        next.ondataavailable = event => {
          if (event.data.size) {
            chunks.push(event.data);
            size += event.data.size;
            if (size >= 85 * 1024 ** 2) stop();
          }
        };
        next.onstop = () => {
          if (recorder !== next) return;
          recorder = undefined;
          if (!chunks.length) return status("No recording was captured.");
          blob = new Blob(chunks, { type: "video/webm" });
          reviewURL = URL.createObjectURL(blob);
          find("[data-preview]").src = reviewURL;
          for (const name of ["preview", "upload", "discard"]) find(`[data-${name}]`).hidden = false;
        };
        next.onerror = () => { stop(); status("The browser stopped capture unexpectedly."); };
        video.onended = stop;
        video.oncapturehandlechange = () => { if (video.getCaptureHandle?.()?.handle !== handle) stop(); };
        document.body.classList.add("tc-recording");
        next.start(1000);
        recording = true;
        find("[data-stop]").disabled = false;
        status("Recording this classroom tab and call audio.");
        sync();
      } catch (error) {
        document.body.classList.remove("tc-recording");
        release();
        find("[data-start]").disabled = !consent?.allowed;
        status(error.message || "The browser could not start capture.");
      } finally { capturePending = false; }
    };
    find("[data-stop]").onclick = stop;
    find("[data-discard]").onclick = () => {
      if (publishPending) return;
      resetReview();
      find("[data-start]").disabled = !consent?.allowed;
      status("Recording discarded.");
    };
    find("[data-upload]").onclick = async () => {
      if (!blob || publishPending || !authorize()) return;
      publishPending = true;
      find("[data-upload]").disabled = true;
      const video = blob;
      try {
        const playback = await publish(video);
        if (blob !== video) return;
        const link = find("[data-replay]");
        link.href = playback;
        link.hidden = false;
        find("[data-request]").disabled = true;
        resetReview();
        status("Replay published. Share the protected link with the authorized recipients.");
      } catch (error) { status(error.message); }
      finally { publishPending = false; find("[data-upload]").disabled = false; }
    };
  } else {
    for (const [selector, allowed] of [["[data-allow]", true], ["[data-deny]", false]]) {
      find(selector).onclick = () => {
        if (!consent) return;
        consent.allowed = allowed;
        sync();
        status(allowed ? "Recording permission granted. You can withdraw it at any time." : "Recording permission declined.");
      };
    }
  }
  return {
    disconnected, receive, sync,
    configure(value) { enabled = value; host.hidden = !value; },
    canClose() { return !recording && !capturePending && !publishPending && !blob && !recorder; },
    close() {
      disconnected();
      if (!teacher) return;
      recorder = undefined;
      resetReview();
      find("[data-replay]").removeAttribute("href");
      find("[data-replay]").hidden = true;
      find("[data-request]").disabled = false;
      host.hidden = true;
    },
  };
}
