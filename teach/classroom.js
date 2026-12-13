import { mountRecording } from "./recording.js?v=22";
import { avatarChoices, mountGreenroom, mountInviteProfile } from "./greenroom.js?v=22";
import { mountArcade } from "./arcade.js?v=22";
import { mountBoard } from "./board.js?v=22";
import { adjustableCamera } from "./classroom-tiles.js?v=22";
import { createDice } from "./play/dice.js?v=22";

export const productionService = "https://teacherchris-classroom.vercel.app";
// The classroom's own Rewards fork, isolated from the main Rewards app.
export const rewardsPath = new URL("../rewards/", import.meta.url).pathname;
const loopback = hostname => hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
const roomPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const isInvite = value => typeof value === "string" &&
  value.length <= 512 && /^[\w-]+\.[\w-]+$/.test(value);
let sdkLoad;
function sdk() {
  if (!sdkLoad) sdkLoad = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/dist/livekit-client.umd.min.js";
    script.integrity = "sha384-aX65yraO8QS/oFwfZYrwxwYQNOd5fnZLlEeTht+DzWet1pPZsczbP7Ha9FaRWYnY";
    script.crossOrigin = "anonymous";
    const failed = () => {
      sdkLoad = undefined;
      script.remove();
      reject(new Error("The LiveKit client could not load."));
    };
    script.onload = () => {
      const client = window.LivekitClient;
      if (!client?.Room) return failed();
      client.setLogLevel(client.LogLevel.silent);
      resolve(client);
    };
    script.onerror = failed;
    document.head.append(script);
  });
  return sdkLoad;
}

function secureURL(value, secure, local, message) {
  try {
    const url = new URL(value);
    const allowed = url.protocol === secure ||
      (url.protocol === local && loopback(location.hostname) && loopback(url.hostname));
    if (allowed && !url.username && !url.password && !url.search && !url.hash) return url;
  } catch { /* Report a consistent URL error. */ }
  throw new Error(message);
}

export function serviceURL(value) {
  return secureURL(value, "https:", "http:", "Enter a secure classroom service URL.").href.replace(/\/$/, "");
}

export function knownService(endpoint) {
  return endpoint === productionService || (loopback(location.hostname) && loopback(new URL(endpoint).hostname));
}

async function responseObject(response) {
  const reader = response.body?.getReader();
  let bytes = 0;
  let body = "";
  const decoder = new TextDecoder();
  try {
    if (!reader) throw Error();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 16384) throw Error();
      body += decoder.decode(value, { stream: true });
    }
    const parsed = JSON.parse(body + decoder.decode());
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch { /* Report malformed and oversized responses alike. */ }
  finally { reader?.cancel().catch(() => {}); }
  throw new Error("The classroom service returned an invalid response.");
}

export async function classroomRequest(endpoint, path, { capability, startsAt } = {}) {
  const headers = {};
  if (path === "/session") {
    if (!isInvite(capability)) throw new Error("The classroom invite is invalid.");
    headers.Authorization = "Bearer " + capability;
  }
  if (startsAt !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(serviceURL(endpoint) + path, {
    method: "POST", headers, body: startsAt === undefined ? undefined : JSON.stringify({ startsAt }),
    credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12000),
  });
  if (response.status === 401) {
    throw new Error("The classroom invitation has expired or is invalid.");
  }
  if (response.status === 400) throw new Error("Choose a future lesson time.");
  if (response.status === 425) {
    const pending = await responseObject(response);
    const time = new Date(pending.startsAt);
    if (Number.isFinite(time.valueOf())) {
      throw Object.assign(new Error(`Classroom opens ${time.toLocaleString()}.`), { startsAt: time.valueOf(), serverNow: pending.serverNow, game: pending.game });
    }
  }
  if (!response.ok) throw new Error("The classroom service is unavailable.");
  const details = await responseObject(response);
  if (!roomPattern.test(details.room) || typeof details.room !== "string" ||
    (path === "/classrooms" && (!isInvite(details.teacher) || !isInvite(details.student) ||
      !Number.isSafeInteger(details.startsAt) || !Number.isSafeInteger(details.expiresAt)))) {
    throw new Error("The classroom service returned an invalid response.");
  }
  return details;
}

export function mountClassroom(host, role) {
  host.innerHTML = `
    <section class="call classroom-call" aria-label="Classroom call" data-call>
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
      <div class="recording-controls" data-recording hidden></div>
    </section>
    <section data-greenroom hidden></section>
    <section data-invite-profile hidden></section>
    <section class="classroom-board" aria-label="Whiteboard">
      <h2 data-board-title>Shared whiteboard</h2>
      ${role === "teacher" ? `
        <p data-preparation-note hidden>Prepare cards, notes, and worksheets here. Use Copy prepared board during class to share your work.</p>
        <button type="button" data-copy-prepared hidden>Copy prepared board</button>
        <button type="button" data-save-class hidden>Save class whiteboards</button>
        <p data-preparation-status role="status"></p>` : ""}
      <section class="lesson-arcade" data-arcade></section>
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
  const greenroom = role === "student" && mountGreenroom(find("[data-greenroom]"));
  const profileHost = find("[data-invite-profile]");
  const inviteProfile = role === "student" && mountInviteProfile(profileHost, profile => send("tc.profile", profile));
  const shareStatus = find("[data-share-status]");
  const message = text => { find("[data-call-status]").textContent = text; };
  const shareSupported = Boolean(navigator.mediaDevices?.getDisplayMedia);
  const media = new Map();
  const cameraLayouts = new Map();
  let room, roomId, invitation, goal, generation = 0;
  let connected = false;
  let delivery = { tail: Promise.resolve(), count: 0 };
  let needsSnapshot = false;
  let awaitingSnapshot = false;
  let peerSync, scheduledRetry;
  const otherRole = role === "teacher" ? "student" : "teacher";

  let celebrationQueue = [];
  let celebrationTimer;
  function celebrate({ first, last, avatar }) {
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last < first) return;
    const key = `tc.arcade.celebration.${roomId}.${role}`;
    try {
      first = Math.max(first, Number(localStorage.getItem(key) || 0) + 1);
      if (first > last) return;
      localStorage.setItem(key, String(last));
    } catch { return; }
    celebrationQueue.push({ first, last, avatar });
    if (!celebrationTimer) playCelebration();
  }

  function playCelebration() {
    const event = celebrationQueue[0];
    if (!event) { celebrationTimer = undefined; return; }
    const cameraTile = [...media.values()].find(entry => entry.cameraTrack &&
      entry.identity === "student" && !entry.tile.hidden)?.tile;
    const badge = document.createElement("div");
    badge.className = cameraTile ? "arcade-celebration on-camera" : "arcade-celebration";
    badge.setAttribute("role", "status");
    badge.textContent = `😎 👑 ${event.first * 10} Rewards points!`;
    if (cameraTile) cameraTile.classList.add("arcade-camera-tile");
    if (!cameraTile && typeof event.avatar === "string") {
      try {
        const url = new URL(event.avatar);
        if (url.origin === location.origin && url.pathname.startsWith(rewardsPath)) {
          const image = document.createElement("img");
          image.src = url.href;
          image.alt = "";
          badge.prepend(image);
        }
      } catch { /* The text celebration works without an avatar. */ }
    }
    (cameraTile || find("[data-arcade]")).append(badge);
    if (event.first++ >= event.last) celebrationQueue.shift();
    celebrationTimer = setTimeout(() => { badge.remove(); playCelebration(); }, 1400);
  }

  const arcade = mountArcade(find("[data-arcade]"), {
    role, celebrate, send: (value, topic = "tc.arcade") => send(topic, value),
    showPrepared(count, page) {
      board.showPrepared(count, page);
      copyPrepared.hidden = saveClass.hidden = true;
    },
    onPreparedSelection: value => api.onPreparedSelection(value),
    onPreparedWaiting(waiting) {
      if (waiting) greenroom?.wait?.();
      else greenroom?.hide?.();
    },
  });

  const recording = mountRecording(find("[data-recording]"), {
    role, send: value => send("tc.recording", value),
    authorize: () => api.authorizeRecording(),
    publish: blob => api.publishRecording(blob),
    callAudio: () => [
      ...[...media.values()].filter(entry => entry.track.kind === "audio").map(entry => entry.track.mediaStreamTrack),
      ...[...(room?.localParticipant.audioTrackPublications.values() || [])]
        .filter(publication => !publication.isMuted).map(publication => publication.track?.mediaStreamTrack),
    ],
  });

  function send(topic, body) {
    const current = room;
    if (!connected || !current?.remoteParticipants.has(otherRole)) return;
    const queue = delivery;
    if (queue.count >= 24) {
      needsSnapshot = true;
      return;
    }
    const data = JSON.stringify(body);
    queue.count += 1;
    queue.tail = queue.tail.then(async () => {
      if (connected && room === current && current.remoteParticipants.has(otherRole)) {
        await current.localParticipant.sendText(data, { topic, destinationIdentities: [otherRole] });
      }
    }).catch(() => {
      if (room === current) needsSnapshot = true;
    }).finally(() => { queue.count -= 1; });
  }

  const board = mountBoard(find("[data-board]"), edits => send("tc.board", edits), role, arcade.boardChanged);
  const boardSection = find(".classroom-board");

  // Shared dice: either participant rolls, both see the same faces land.
  const diceStage = document.createElement("div");
  diceStage.className = "board-dice";
  diceStage.hidden = true;
  const diceFaces = document.createElement("div");
  const diceTotal = document.createElement("p");
  diceTotal.setAttribute("role", "status");
  diceStage.append(diceFaces, diceTotal);
  find(".board-stage").append(diceStage);
  const sharedDice = createDice(diceFaces, 2);
  let diceHide;
  async function showRoll(values, who) {
    clearTimeout(diceHide);
    diceStage.hidden = false;
    diceTotal.textContent = "Rolling…";
    await sharedDice.roll(values);
    diceTotal.textContent = `${who} rolled ${values[0]} + ${values[1]} = ${values[0] + values[1]}`;
    diceHide = setTimeout(() => { diceStage.hidden = true; }, 6000);
  }
  const diceButton = document.createElement("button");
  diceButton.type = "button";
  diceButton.className = "tool tool-dice";
  diceButton.setAttribute("aria-label", "Roll dice");
  diceButton.title = "Roll the dice for everyone";
  diceButton.innerHTML = '<svg class="tool-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 4h16v16H4zM8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01"/></svg>';
  diceButton.onclick = () => {
    const values = [1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)];
    send("tc.dice", { values });
    showRoll(values, "You");
  };
  find(".board-toolbar").insertBefore(diceButton, find(".tool-gap"));
  const copyPrepared = find("[data-copy-prepared]");
  const saveClass = find("[data-save-class]");
  if (copyPrepared) copyPrepared.onclick = () => {
    find("[data-preparation-status]").textContent = board.copyPreparation();
  };
  if (saveClass) saveClass.onclick = () => {
    find("[data-preparation-status]").textContent = board.saveToPreparation();
  };

  function sync(topic = "tc.board") {
    send(topic, board.snapshot());
    if (role === "teacher") send("tc.goal", goal ?? null);
    arcade.sync();
    inviteProfile?.sync?.();
    recording.sync();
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
      awaitingSnapshot = true;
    }
    requestSnapshot();
    // Refresh the tiny read-only projection while Rewards is connected.
    if (role === "teacher") send("tc.goal", goal ?? null);
    arcade.sync();
    inviteProfile?.sync?.();
    recording.sync();
  }, 5000);

  let peerPresent = false;
  function presence() {
    const present = Boolean(connected && room?.remoteParticipants.has(otherRole));
    if (present !== peerPresent) {
      peerPresent = present;
      api.onPresence(present);
    }
  }

  function controls() {
    presence();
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
    let adjustment;
    const cameraTrack = track.kind === "video" && !screening;
    element.autoplay = true;
    element.playsInline = true;
    if (local) element.muted = true;
    if (track.kind === "video") {
      tile.ariaLabel = screening ? `${name} is sharing a screen` : `${name} camera`;
      tile.hidden = cameraTrack && publication.isMuted;
      if (role === "teacher" && cameraTrack) {
        if (!cameraLayouts.has(name)) cameraLayouts.set(name, {});
        adjustment = adjustableCamera(tile, name, cameraLayouts.get(name));
      } else {
        const caption = document.createElement("span");
        caption.textContent = screening ? `${name}’s screen` : name;
        tile.append(caption);
      }
    }
    tile.append(element);
    (screening ? presentation : people).append(tile);
    adjustment?.apply();
    media.set(key, { tile, element, track, adjustment, cameraTrack, identity: participant.identity });
    controls();
  }

  function detach(publication) {
    const entry = media.get(publication.trackSid);
    if (!entry) return;
    entry.adjustment?.dispose();
    entry.track.detach(entry.element);
    entry.tile.remove();
    media.delete(publication.trackSid);
    controls();
  }

  function clearMedia() {
    for (const trackSid of media.keys()) detach({ trackSid });
  }

  function showCamera(publication, visible) {
    const entry = media.get(publication.trackSid);
    if (!entry?.cameraTrack) return;
    entry.tile.hidden = !visible;
    if (visible) entry.adjustment?.apply();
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
    let readers = 0;
    current.registerTextStreamHandler(topic, async (reader, participant) => {
      if (current !== room || participant?.identity !== otherRole || reader.info.size > limit || readers >= 4) {
        try { await reader.cancel?.(); } catch { /* The stream may already be closed. */ }
        return;
      }
      readers += 1;
      let body = "";
      try {
        for await (const chunk of reader) {
          body += chunk;
          if (body.length > limit) return;
        }
        if (current === room) handler(JSON.parse(body));
      } catch { /* Ignore incomplete or invalid streams. */ }
      finally { readers -= 1; }
    });
  }

  const api = {
    message,
    onGoal: () => {},
    arcade,
    recording,
    authorizeRecording: () => false,
    publishRecording: async () => { throw new Error("Replay storage is unavailable."); },
    onRoom: () => {},
    onPreparedSelection: () => {},
    onInviteProfile: () => {},
    onPresence: () => {},
    get peerPresent() { return peerPresent; },
    prepare() {
      find("[data-call]").hidden = true;
      boardSection.hidden = false;
      find("[data-board-title]").textContent = "Prepare whiteboard";
      find("[data-preparation-note]").hidden = false;
      find("[data-preparation-status]").textContent = "";
      copyPrepared.hidden = true;
      saveClass.hidden = true;
      board.prepare();
    },
    worksheetTarget() {
      if (boardSection.hidden) return null;
      const boardRoom = roomId;
      const attempt = generation;
      const revision = board.revision();
      return (canvas, material) => boardRoom === roomId && attempt === generation &&
        revision === board.revision() && !boardSection.hidden &&
        board.placeWorksheet(canvas, material);
    },
    setPageLoader: board.setPageLoader,
    publishGoal(value) {
      goal = value && { earned: value.earned, target: value.target, round: value.round, done: value.done };
      send("tc.goal", goal ?? null);
    },
    async join(credentials) {
      clearTimeout(scheduledRetry);
      invitation = credentials;
      const attempt = ++generation;
      join.hidden = true;
      find("[data-call]").hidden = false;
      boardSection.hidden = !roomId;
      find("[data-board-title]").textContent = "Shared whiteboard";
      if (copyPrepared) {
        copyPrepared.hidden = !roomId;
        saveClass.hidden = !roomId;
        find("[data-preparation-note]").hidden = true;
        find("[data-preparation-status]").textContent = "";
      }
      message("Joining classroom…");
      try {
        const details = await classroomRequest(credentials.endpoint, "/session", { capability: credentials.capability });
        if (details.role !== role || (credentials.room && credentials.room !== details.room) ||
            typeof details.token !== "string" || details.token.length > 8192 ||
            !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(details.token)) {
          throw new Error("The classroom service returned an invalid session.");
        }
        const url = secureURL(details.url, "wss:", "ws:", "The classroom service returned an invalid media URL.");
        const { Room, RoomEvent, DisconnectReason } = await sdk();
        if (attempt !== generation) return false;
        if (room) await api.disconnect(false);
        if (attempt !== generation) return false;
        if (roomId !== details.room) {
          roomId = details.room;
          board.open(roomId, role);
          arcade.open(roomId, credentials.prepared);
          api.onRoom();
        }
        const current = new Room({ adaptiveStream: true, dynacast: true });
        room = current;
        current.on(RoomEvent.TrackSubscribed, (track, pub, p) => attach(track, pub, p));
        current.on(RoomEvent.TrackUnsubscribed, (_track, pub) => detach(pub));
        current.on(RoomEvent.LocalTrackPublished, (pub, p) => { if (pub.track) attach(pub.track, pub, p, true); });
        current.on(RoomEvent.LocalTrackUnpublished, detach);
        current.on(RoomEvent.TrackMuted, pub => showCamera(pub, false));
        current.on(RoomEvent.TrackUnmuted, pub => showCamera(pub, true));
        current.on(RoomEvent.AudioPlaybackStatusChanged, () => { audio.hidden = current.canPlaybackAudio; });
        current.on(RoomEvent.ParticipantConnected, () => {
          recording.disconnected();
          presence();
          syncPeer();
        });
        current.on(RoomEvent.ParticipantDisconnected, () => {
          recording.disconnected();
          presence();
          if (role === "student") api.onGoal(null);
        });
        const reconnecting = () => {
          if (room !== current || !connected) return;
          connected = false;
          recording.disconnected();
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
          recording.disconnected();
          clearMedia();
          controls();
          if (role === "student") api.onGoal(null);
          join.hidden = false;
          message(reason === DisconnectReason?.DUPLICATE_IDENTITY
            ? "This classroom seat opened on another device."
            : "Call disconnected. Rejoin to continue.");
        });
        receive(current, "tc.recording", 512, recording.receive);
        receive(current, "tc.arcade", 12000, arcade.receive);
        if (role === "student") receive(current, "tc.celebration", 1024, celebrate);
        if (role === "teacher") receive(current, "tc.profile", 512, value => {
          if (typeof value?.name === "string" && value.name.length <= 40 &&
              (value.avatar === "" || Object.hasOwn(avatarChoices, value.avatar))) api.onInviteProfile(value);
        });
        receive(current, "tc.board", 2_000_000, edits => board.merge(edits));
        receive(current, "tc.dice", 128, value => {
          const values = value?.values;
          if (Array.isArray(values) && values.length === 2 && values.every(n => Number.isInteger(n) && n >= 1 && n <= 6)) {
            showRoll(values, otherRole === "teacher" ? "Teacher" : "Student");
          }
        });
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
        await current.connect(url.href, details.token);
        if (attempt !== generation || room !== current) return false;
        connected = true;
        greenroom?.hide?.();
        inviteProfile?.open?.(credentials, false);
        audio.hidden = current.canPlaybackAudio;
        controls();
        message("Call connected.");
        boardSection.hidden = false;
        if (copyPrepared) copyPrepared.hidden = saveClass.hidden = Boolean(credentials.prepared);
        syncPeer();
        return true;
      } catch (error) {
        if (attempt !== generation) return false;
        await api.disconnect(false);
        if (attempt !== generation) return false;
        join.hidden = false;
        if (error.startsAt) {
          inviteProfile?.open?.(credentials, true);
          message(error.message);
          join.textContent = "Try to join now";
          const delay = greenroom
            ? greenroom.show(error.startsAt, error.serverNow, error.game)
            : Math.max(250, error.startsAt - Date.now() + 500);
          scheduledRetry = setTimeout(() => api.join(credentials), Math.min(2_147_483_647, delay));
          return false;
        }
        message(error.message?.startsWith("The classroom") || error.message === "The LiveKit client could not load."
          ? error.message : "Could not join the classroom. Check the connection and rejoin.");
        return false;
      }
    },
    async disconnect(reset = true) {
      clearTimeout(scheduledRetry);
      join.textContent = "Rejoin call";
      if (reset) {
        greenroom?.hide?.();
        inviteProfile?.close?.();
        api.onInviteProfile();
        ++generation;
        roomId = undefined;
        invitation = undefined;
        join.hidden = true;
        boardSection.hidden = true;
        board.close();
        arcade.close();
        recording.close();
        clearTimeout(celebrationTimer);
        celebrationTimer = undefined;
        celebrationQueue = [];
        host.querySelectorAll(".arcade-celebration").forEach(badge => badge.remove());
        goal = null;
      }
      clearTimeout(peerSync);
      awaitingSnapshot = false;
      needsSnapshot = false;
      delivery = { tail: Promise.resolve(), count: 0 };
      const current = room;
      room = undefined;
      connected = false;
      clearMedia();
      controls();
      await current?.disconnect();
    },
  };
  boardSection.hidden = true;
  controls();
  return api;
}
