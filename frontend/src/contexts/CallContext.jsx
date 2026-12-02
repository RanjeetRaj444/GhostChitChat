import {
  createContext,
  useContext,
  useState,
  useRef,
  useCallback,
  useEffect,
} from "react";
import { useSocket } from "./SocketContext";
import { useAuth } from "./AuthContext";
import toast from "react-hot-toast";

const CallContext = createContext();

export function useCall() {
  return useContext(CallContext);
}

// STUN alone fails to establish media (not just signaling) across many
// real-world NATs/firewalls — classic symptom: the call connects but audio
// only flows in one direction, or not at all. The free OpenRelay TURN
// service is used as a fallback relay so media still gets through in those
// cases. For a production app at scale, swap this for a dedicated/paid TURN
// provider (Metered, Twilio, Xirsys, or self-hosted coturn).
const ICE_SERVERS = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    {
      urls: "turn:openrelay.metered.ca:80",
      username: "openrelayproject",
      credential: "openrelayproject",
    },
    {
      urls: "turn:openrelay.metered.ca:443",
      username: "openrelayproject",
      credential: "openrelayproject",
    },
    {
      urls: "turn:openrelay.metered.ca:443?transport=tcp",
      username: "openrelayproject",
      credential: "openrelayproject",
    },
  ],
};

const NO_CAMERA_ERRORS = new Set([
  "NotFoundError",
  "OverconstrainedError",
  "NotReadableError",
]);

export function CallProvider({ children }) {
  const { socket } = useSocket();
  const { currentUser } = useAuth();

  // 'idle' | 'incoming' | 'lobby' | 'outgoing' | 'active'
  // 'lobby' = local camera/mic preview + toggles, shown before a call is
  // actually placed (caller) or actually joined (callee), like Meet/Zoom.
  const [callState, setCallState] = useState("idle");
  const [callType, setCallType] = useState("video"); // requested type
  const [remoteUser, setRemoteUser] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [hasCamera, setHasCamera] = useState(true); // false once we know this device has no usable camera
  const [mediaError, setMediaError] = useState(null);
  const [lobbyRole, setLobbyRole] = useState(null); // 'caller' | 'callee'

  const callIdRef = useRef(null);
  const peerIdRef = useRef(null);
  const lobbyRoleRef = useRef(null); // 'caller' | 'callee'
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const pendingCandidatesRef = useRef([]);
  const facingModeRef = useRef("user");
  const originalTitleRef = useRef(
    typeof document !== "undefined" ? document.title : "",
  );

  const cleanup = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    pendingCandidatesRef.current = [];
    callIdRef.current = null;
    peerIdRef.current = null;
    lobbyRoleRef.current = null;
    setLobbyRole(null);
    setLocalStream(null);
    setRemoteStream(null);
    setRemoteUser(null);
    setCallState("idle");
    setIsMuted(false);
    setIsCameraOff(false);
    setHasCamera(true);
    setMediaError(null);
  }, []);

  const createPeerConnection = useCallback(() => {
    const pc = new RTCPeerConnection(ICE_SERVERS);

    pc.onicecandidate = (event) => {
      if (event.candidate && peerIdRef.current) {
        socket.emit("call_ice_candidate", {
          targetUserId: peerIdRef.current,
          callId: callIdRef.current,
          candidate: event.candidate,
        });
      }
    };

    pc.ontrack = (event) => {
      setRemoteStream(event.streams[0]);
    };

    pc.onconnectionstatechange = () => {
      console.log("Call connection state:", pc.connectionState);
    };
    pc.oniceconnectionstatechange = () => {
      console.log("Call ICE connection state:", pc.iceConnectionState);
    };

    return pc;
  }, [socket]);

  // Requests local media for the given call type. If video is requested but
  // this device has no usable camera, falls back to audio-only instead of
  // failing the whole call (matches Meet/Zoom's "join without camera").
  const getLocalMedia = useCallback(async (type) => {
    try {
      const constraints =
        type === "video"
          ? { video: { facingMode: facingModeRef.current }, audio: true }
          : { video: false, audio: true };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      localStreamRef.current = stream;
      setLocalStream(stream);
      setHasCamera(true);
      setMediaError(null);
      return stream;
    } catch (error) {
      if (type === "video" && NO_CAMERA_ERRORS.has(error.name)) {
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            video: false,
            audio: true,
          });
          localStreamRef.current = audioOnly;
          setLocalStream(audioOnly);
          setHasCamera(false);
          setMediaError(null);
          toast("No camera detected — joining with audio only");
          return audioOnly;
        } catch (audioError) {
          setMediaError(
            "No camera or microphone available on this device.",
          );
          throw audioError;
        }
      }
      setMediaError(
        error.name === "NotAllowedError"
          ? "Camera/microphone access was denied. Allow access in your browser to continue."
          : "Could not access your camera or microphone.",
      );
      throw error;
    }
  }, []);

  // Caller: open the lobby (preview + toggles) before actually ringing.
  const startCall = useCallback(
    async (targetUser, type) => {
      if (callState !== "idle" || callIdRef.current) return;

      callIdRef.current = `${currentUser._id}-${Date.now()}`;
      peerIdRef.current = targetUser._id;
      lobbyRoleRef.current = "caller";
      setLobbyRole("caller");
      setCallType(type);
      setRemoteUser(targetUser);
      setCallState("lobby");

      try {
        await getLocalMedia(type);
      } catch (error) {
        console.error("Failed to access media for call:", error);
        toast.error("Could not access camera/microphone");
        cleanup();
      }
    },
    [callState, currentUser, getLocalMedia, cleanup],
  );

  // Callee: move from "incoming" ringing into the lobby (own preview before
  // actually joining).
  const openLobbyForIncomingCall = useCallback(async () => {
    if (callState !== "incoming") return;
    lobbyRoleRef.current = "callee";
    setLobbyRole("callee");
    setCallState("lobby");

    try {
      await getLocalMedia(callType);
    } catch (error) {
      console.error("Failed to access media for call:", error);
      toast.error("Could not access camera/microphone");
      if (peerIdRef.current) {
        socket.emit("call_reject", {
          targetUserId: peerIdRef.current,
          callId: callIdRef.current,
        });
      }
      cleanup();
    }
  }, [callState, callType, getLocalMedia, socket, cleanup]);

  // Confirm button in the lobby — actually places the call (caller) or
  // actually joins it (callee).
  const confirmLobby = useCallback(() => {
    if (callState !== "lobby" || !localStreamRef.current) return;

    if (lobbyRoleRef.current === "caller") {
      socket.emit("call_invite", {
        targetUserId: peerIdRef.current,
        callType: hasCamera ? callType : "audio",
        callId: callIdRef.current,
        callerProfile: {
          username: currentUser.username,
          avatar: currentUser.avatar,
        },
      });
      setCallState("outgoing");
    } else {
      const pc = createPeerConnection();
      pcRef.current = pc;
      localStreamRef.current
        .getTracks()
        .forEach((track) => pc.addTrack(track, localStreamRef.current));
      socket.emit("call_answer", {
        targetUserId: peerIdRef.current,
        callId: callIdRef.current,
      });
      setCallState("active");
    }
  }, [callState, hasCamera, callType, socket, currentUser, createPeerConnection]);

  // Cancel out of the lobby without ever ringing/joining.
  const cancelLobby = useCallback(() => {
    if (lobbyRoleRef.current === "callee" && peerIdRef.current) {
      socket.emit("call_reject", {
        targetUserId: peerIdRef.current,
        callId: callIdRef.current,
      });
    }
    cleanup();
  }, [socket, cleanup]);

  const rejectCall = useCallback(() => {
    if (peerIdRef.current) {
      socket.emit("call_reject", {
        targetUserId: peerIdRef.current,
        callId: callIdRef.current,
      });
    }
    cleanup();
  }, [socket, cleanup]);

  const endCall = useCallback(() => {
    if (peerIdRef.current) {
      socket.emit("call_end", {
        targetUserId: peerIdRef.current,
        callId: callIdRef.current,
      });
    }
    cleanup();
  }, [socket, cleanup]);

  const toggleMute = useCallback(() => {
    if (!localStreamRef.current) return;
    const audioTrack = localStreamRef.current.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      setIsMuted(!audioTrack.enabled);
    }
  }, []);

  const toggleCamera = useCallback(() => {
    if (!localStreamRef.current) return;
    const videoTrack = localStreamRef.current.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.enabled = !videoTrack.enabled;
      setIsCameraOff(!videoTrack.enabled);
    }
  }, []);

  // Switches between front/back (or any other available) camera by
  // requesting a new video track and swapping it into the existing peer
  // connection via replaceTrack — no renegotiation needed.
  const flipCamera = useCallback(async () => {
    if (!localStreamRef.current || !hasCamera) return;
    facingModeRef.current = facingModeRef.current === "user" ? "environment" : "user";

    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facingModeRef.current },
        audio: false,
      });
      const newTrack = newStream.getVideoTracks()[0];
      if (!newTrack) return;

      const oldTrack = localStreamRef.current.getVideoTracks()[0];
      if (oldTrack) {
        localStreamRef.current.removeTrack(oldTrack);
        oldTrack.stop();
      }
      localStreamRef.current.addTrack(newTrack);
      setLocalStream(localStreamRef.current);

      const sender = pcRef.current
        ?.getSenders()
        .find((s) => s.track?.kind === "video");
      if (sender) await sender.replaceTrack(newTrack);
    } catch (error) {
      console.error("Failed to flip camera:", error);
      toast.error("Could not switch camera");
    }
  }, [hasCamera]);

  useEffect(() => {
    if (!socket) return;

    const handleInvite = (data) => {
      if (callState !== "idle") {
        socket.emit("call_reject", {
          targetUserId: data.callerId,
          callId: data.callId,
        });
        return;
      }
      callIdRef.current = data.callId;
      peerIdRef.current = data.callerId;
      setCallType(data.callType);
      setRemoteUser({ _id: data.callerId, ...data.callerProfile });
      setCallState("incoming");
    };

    const handleAnswer = async () => {
      if (pcRef.current) return; // already handled (duplicate event)
      try {
        const pc = createPeerConnection();
        pcRef.current = pc;
        const stream = localStreamRef.current || (await getLocalMedia(callType));
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit("call_offer", {
          targetUserId: peerIdRef.current,
          callId: callIdRef.current,
          sdp: offer,
        });
        setCallState("active");
      } catch (error) {
        console.error("Failed to create offer:", error);
        toast.error("Could not access camera/microphone");
        endCall();
      }
    };

    const handleOffer = async (data) => {
      const pc = pcRef.current;
      if (!pc || data.callId !== callIdRef.current) return;
      await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      for (const candidate of pendingCandidatesRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      }
      pendingCandidatesRef.current = [];

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit("call_answer_sdp", {
        targetUserId: peerIdRef.current,
        callId: callIdRef.current,
        sdp: answer,
      });
    };

    const handleAnswerSdp = async (data) => {
      const pc = pcRef.current;
      if (!pc || data.callId !== callIdRef.current) return;
      await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
      for (const candidate of pendingCandidatesRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      }
      pendingCandidatesRef.current = [];
    };

    const handleIceCandidate = async (data) => {
      if (data.callId !== callIdRef.current) return;
      const pc = pcRef.current;
      if (!pc || !pc.remoteDescription) {
        pendingCandidatesRef.current.push(data.candidate);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      } catch (error) {
        console.error("Failed to add ICE candidate:", error);
      }
    };

    const handleReject = () => {
      toast("Call declined");
      cleanup();
    };

    const handleEnd = () => {
      toast("Call ended");
      cleanup();
    };

    const handleBusy = () => {
      toast.error("User is on another call");
      cleanup();
    };

    const handleUnavailable = () => {
      toast.error("User is not available");
      cleanup();
    };

    socket.on("call_invite", handleInvite);
    socket.on("call_answer", handleAnswer);
    socket.on("call_offer", handleOffer);
    socket.on("call_answer_sdp", handleAnswerSdp);
    socket.on("call_ice_candidate", handleIceCandidate);
    socket.on("call_reject", handleReject);
    socket.on("call_end", handleEnd);
    socket.on("call_busy", handleBusy);
    socket.on("call_unavailable", handleUnavailable);

    return () => {
      socket.off("call_invite", handleInvite);
      socket.off("call_answer", handleAnswer);
      socket.off("call_offer", handleOffer);
      socket.off("call_answer_sdp", handleAnswerSdp);
      socket.off("call_ice_candidate", handleIceCandidate);
      socket.off("call_reject", handleReject);
      socket.off("call_end", handleEnd);
      socket.off("call_busy", handleBusy);
      socket.off("call_unavailable", handleUnavailable);
    };
  }, [socket, callState, callType, createPeerConnection, getLocalMedia, cleanup, endCall]);

  // Flash the tab title and fire a browser notification while a call is
  // ringing and the tab isn't the one the user is looking at.
  useEffect(() => {
    if (callState !== "incoming") {
      document.title = originalTitleRef.current;
      return;
    }

    if (
      typeof Notification !== "undefined" &&
      Notification.permission === "default"
    ) {
      Notification.requestPermission();
    }

    let notification;
    if (
      (document.hidden || !document.hasFocus()) &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted"
    ) {
      notification = new Notification(
        `Incoming ${callType === "video" ? "video" : "voice"} call`,
        {
          body: remoteUser?.username || "Someone is calling you",
          icon: remoteUser?.avatar || "/default-avatar.svg",
          tag: "ghostchitchat-incoming-call",
        },
      );
      notification.onclick = () => {
        window.focus();
        notification.close();
      };
    }

    let flashOn = false;
    const intervalId = setInterval(() => {
      if (!document.hidden && document.hasFocus()) return;
      flashOn = !flashOn;
      document.title = flashOn
        ? `📞 Incoming call — ${remoteUser?.username || ""}`
        : originalTitleRef.current;
    }, 1000);

    return () => {
      clearInterval(intervalId);
      document.title = originalTitleRef.current;
      notification?.close();
    };
  }, [callState, callType, remoteUser]);

  const value = {
    callState,
    callType,
    remoteUser,
    localStream,
    remoteStream,
    isMuted,
    isCameraOff,
    hasCamera,
    mediaError,
    lobbyRole,
    startCall,
    openLobbyForIncomingCall,
    confirmLobby,
    cancelLobby,
    rejectCall,
    endCall,
    toggleMute,
    toggleCamera,
    flipCamera,
  };

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}
