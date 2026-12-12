import { mountBoard } from "./board.js";

let sdkLoad;
function sdk() {
  if (!sdkLoad) sdkLoad = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/livekit-client@2.25.0/dist/livekit-client.umd.min.js";
    script.integrity = "sha384-mgnUpkmaZcOb1YpuYfvc9oPtGiRL7gqnGGzj6BUPIv1Sd4MuYXyl0CJ0hYjGUg0z";
    script.crossOrigin = "anonymous";
    script.onload = () => {
      window.LivekitClient.setLogLevel(window.LivekitClient.LogLevel.silent);
      resolve(window.LivekitClient);
    };
    script.onerror = () => {
      sdkLoad = undefined;
      reject(new Error("The LiveKit client could not load."));
    };
    document.head.append(script);
  });
  return sdkLoad;
}

export function serviceURL(value) {
  const url = new URL(value);
  const loopback = ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
    url.username || url.password || url.search || url.hash) throw new Error("Enter a secure classroom service URL.");
  return url.href.replace(/\/$/, "");
}

export async function classroomRequest(endpoint, path, capability) {
  if (!/^[\w.~-]{1,512}$/.test(capability)) throw new Error("The classroom key or invite is invalid.");
  const response = await fetch(serviceURL(endpoint) + path, {
    method: "POST", headers: { Authorization: "Bearer " + capability },
    credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12000),
  });
  if (response.status === 401) throw new Error("The classroom key or invitation has expired or is invalid.");
  if (!response.ok) throw new Error("The classroom service is unavailable.");
  return response.json();
}

export function mountClassroom(host, role) {
  host.innerHTML = `
    <section class="call classroom-call" aria-label="Classroom call">
      <div class="call-bar">
        <strong>Classroom call</strong>
        <div class="actions">
          <button type="button" data-join hidden>Rejoin call</button>
          <button type="button" data-mic disabled>Turn on mic</button>
          <button type="button" data-camera disabled>Turn on camera</button>
          <button type="button" data-share disabled>Share screen</button>
          <button type="button" data-audio hidden>Enable incoming audio</button>
        </div>
        <span role="status" data-call-status></span>
      </div>
      <p data-share-status role="status"></p>
      <div class="presentation" data-presentation hidden></div>
      <div class="call-people" data-people></div>
    </section>
    <section class="classroom-board" aria-label="Whiteboard">
      <h2>Shared whiteboard</h2>
      <div data-board></div>
    </section>`;
  const find = selector => host.querySelector(selector);
  const microphone = find("[data-mic]");
  const camera = find("[data-camera]");
  const share = find("[data-share]");
  const audio = find("[data-audio]");
  const join = find("[data-join]");
  const presentation = find("[data-presentation]");
  const people = find("[data-people]");
  const shareStatus = find("[data-share-status]");
  const message = text => { find("[data-call-status]").textContent = text; };
  const shareSupported = Boolean(navigator.mediaDevices?.getDisplayMedia);
  const media = new Map();
  let room, roomId, invitation, goal, generation = 0;
  let connected = false;
  let outbound = Promise.resolve();
  let needsSnapshot = false;
  let awaitingSnapshot = false;
  let peerSync;
  const otherRole = role === "teacher" ? "student" : "teacher";

  function send(topic, body) {
    const current = room;
    if (!connected || !current?.remoteParticipants.has(otherRole)) return;
    const data = JSON.stringify(body);
    outbound = outbound.catch(() => {}).then(async () => {
      if (connected && room === current && current.remoteParticipants.has(otherRole)) {
        await current.localParticipant.sendText(data, { topic, destinationIdentities: [otherRole] });
      }
    }).catch(() => {
      if (room === current) needsSnapshot = true;
    });
  }

  const board = mountBoard(find("[data-board]"), edits => send("tc.board", edits));

  function sync(topic = "tc.board") {
    send(topic, board.snapshot());
    if (role === "teacher") send("tc.goal", goal ?? null);
  }

  function requestSnapshot() {
    if (awaitingSnapshot) send("tc.sync", null);
  }

  function syncPeer() {
    sync();
    // A seat replacement can preserve the same identity on the other browser.
    // Request a snapshot even if that browser never sees ParticipantConnected.
    awaitingSnapshot = true;
    requestSnapshot();
    clearTimeout(peerSync);
    peerSync = setTimeout(requestSnapshot, 1400);
  }

  window.setInterval(() => {
    if (!connected || !room?.remoteParticipants.has(otherRole)) return;
    if (needsSnapshot) {
      needsSnapshot = false;
      sync();
    }
    requestSnapshot();
    // Refresh the tiny read-only projection while Rewards is connected.
    if (role === "teacher") send("tc.goal", goal ?? null);
  }, 5000);

  function controls() {
    const local = room?.localParticipant;
    microphone.disabled = !connected;
    camera.disabled = !connected;
    share.disabled = !connected || !shareSupported;
    microphone.textContent = local?.isMicrophoneEnabled ? "Mute mic" : "Turn on mic";
    camera.textContent = local?.isCameraEnabled ? "Turn off camera" : "Turn on camera";
    share.textContent = local?.isScreenShareEnabled ? "Stop sharing" : "Share screen";
    presentation.hidden = !presentation.children.length;
    shareStatus.textContent = [...presentation.children].map(child => child.ariaLabel).join(" · ") ||
      (shareSupported ? "" : "Screen sharing is unavailable here. Try a desktop browser or put an image on the board.");
  }

  function attach(track, publication, participant, local = false) {
    const key = publication.trackSid;
    if (media.has(key) || (local && track.kind === "audio")) return;
    const screening = publication.source === "screen_share";
    const tile = document.createElement("div");
    const name = participant.identity === "teacher" ? "Teacher" : "Student";
    const element = track.attach();
    element.autoplay = true;
    element.playsInline = true;
    if (local) element.muted = true;
    if (track.kind === "video") {
      tile.ariaLabel = screening ? `${name} is sharing a screen` : `${name} camera`;
      const caption = document.createElement("span");
      caption.textContent = screening ? `${name}’s screen` : name;
      tile.append(caption);
    }
    tile.append(element);
    (screening ? presentation : people).append(tile);
    media.set(key, { tile, element, track });
    controls();
  }

  function detach(publication) {
    const entry = media.get(publication.trackSid);
    if (!entry) return;
    entry.track.detach(entry.element);
    entry.tile.remove();
    media.delete(publication.trackSid);
    controls();
  }

  function clearMedia() {
    for (const trackSid of media.keys()) detach({ trackSid });
  }

  async function toggle(button, operation, fallback) {
    if (!connected) return;
    button.disabled = true;
    const current = room;
    try { await operation(current.localParticipant); }
    catch {
      if (current === room) {
        controls();
        shareStatus.textContent = fallback;
        return;
      }
    }
    controls();
  }

  microphone.onclick = () => toggle(microphone, p => p.setMicrophoneEnabled(!p.isMicrophoneEnabled),
    "Microphone unavailable. Check browser permissions or choose another device.");
  camera.onclick = () => toggle(camera, p => p.setCameraEnabled(!p.isCameraEnabled),
    "Camera unavailable. Check browser permissions or choose another device.");
  share.onclick = () => toggle(share, p => p.setScreenShareEnabled(!p.isScreenShareEnabled),
    "Screen sharing did not start. Try again on a desktop browser or add an image to the board.");
  audio.onclick = () => room?.startAudio().catch(() => message("Use your browser’s audio permissions, then retry."));
  join.onclick = () => api.join(invitation);

  function receive(current, topic, limit, handler) {
    current.registerTextStreamHandler(topic, async (reader, participant) => {
      if (participant.identity !== otherRole || reader.info.size > limit) return;
      let body = "";
      try {
        for await (const chunk of reader) {
          body += chunk;
          if (body.length > limit) return;
        }
        if (current === room) handler(JSON.parse(body));
      } catch { /* Ignore incomplete or invalid streams. */ }
    });
  }

  const api = {
    message,
    onGoal: () => {},
    publishGoal(value) {
      goal = value && { earned: value.earned, target: value.target, round: value.round, done: value.done };
      send("tc.goal", goal ?? null);
    },
    async join(credentials) {
      invitation = credentials;
      const attempt = ++generation;
      join.hidden = true;
      find(".classroom-board").hidden = !roomId;
      message("Joining classroom…");
      try {
        const details = await classroomRequest(credentials.endpoint, "/session", credentials.capability);
        if (details.role !== role || !/^[a-f0-9-]{36}$/.test(details.room)) throw new Error("Invalid classroom role.");
        const { Room, RoomEvent, DisconnectReason } = await sdk();
        if (attempt !== generation) return false;
        if (room) await api.disconnect(false);
        if (attempt !== generation) return false;
        if (roomId !== details.room) {
          roomId = details.room;
          board.open(roomId, role);
        }
        const current = new Room({ adaptiveStream: true, dynacast: true });
        room = current;
        current.on(RoomEvent.TrackSubscribed, (track, pub, p) => attach(track, pub, p));
        current.on(RoomEvent.TrackUnsubscribed, (_track, pub) => detach(pub));
        current.on(RoomEvent.LocalTrackPublished, (pub, p) => { if (pub.track) attach(pub.track, pub, p, true); });
        current.on(RoomEvent.LocalTrackUnpublished, detach);
        current.on(RoomEvent.AudioPlaybackStatusChanged, () => { audio.hidden = current.canPlaybackAudio; });
        current.on(RoomEvent.ParticipantConnected, syncPeer);
        current.on(RoomEvent.ParticipantDisconnected, () => {
          if (role === "student") api.onGoal(null);
        });
        const reconnecting = () => {
          if (room !== current || !connected) return;
          connected = false;
          controls();
          message("Call dropped. Reconnecting… Board edits stay in this browser.");
          if (role === "student") api.onGoal(null);
        };
        current.on(RoomEvent.SignalReconnecting, reconnecting);
        current.on(RoomEvent.Reconnecting, reconnecting);
        current.on(RoomEvent.Reconnected, () => {
          if (room !== current) return;
          connected = true;
          controls();
          message("Call reconnected.");
          syncPeer();
        });
        current.on(RoomEvent.Disconnected, reason => {
          if (room !== current) return;
          connected = false;
          room = undefined;
          clearMedia();
          controls();
          if (role === "student") api.onGoal(null);
          join.hidden = false;
          message(reason === DisconnectReason?.DUPLICATE_IDENTITY
            ? "This classroom seat opened on another device."
            : "Call disconnected. Rejoin to continue.");
        });
        receive(current, "tc.board", 2_000_000, edits => board.merge(edits));
        receive(current, "tc.sync", 2_000_000, edits => {
          if (edits === null) sync("tc.sync");
          else if (Array.isArray(edits)) {
            awaitingSnapshot = false;
            board.merge(edits);
          }
        });
        if (role === "student") receive(current, "tc.goal", 256, value => {
          if (value === null || (Number.isFinite(value?.earned) && value.earned >= 0 &&
            Number.isFinite(value.target) && value.target > 0 &&
            Number.isSafeInteger(value.round) && value.round > 0 && typeof value.done === "boolean")) api.onGoal(value);
        });
        await current.connect(details.url, details.token);
        if (attempt !== generation || room !== current) return false;
        connected = true;
        audio.hidden = current.canPlaybackAudio;
        controls();
        message("Call connected.");
        find(".classroom-board").hidden = false;
        syncPeer();
        return true;
      } catch (error) {
        if (attempt !== generation) return false;
        await api.disconnect(false);
        if (attempt !== generation) return false;
        join.hidden = false;
        message(error.message?.startsWith("The classroom") || error.message === "The LiveKit client could not load."
          ? error.message : "Could not join the classroom. Check the connection and rejoin.");
        return false;
      }
    },
    async disconnect(reset = true) {
      if (reset) {
        ++generation;
        roomId = undefined;
        invitation = undefined;
        join.hidden = true;
        find(".classroom-board").hidden = true;
        goal = null;
      }
      clearTimeout(peerSync);
      awaitingSnapshot = false;
      const current = room;
      room = undefined;
      connected = false;
      clearMedia();
      controls();
      await current?.disconnect();
    },
  };
  find(".classroom-board").hidden = true;
  controls();
  return api;
}
