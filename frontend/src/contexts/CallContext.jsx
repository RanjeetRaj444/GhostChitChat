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

const ICE_SERVERS = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

export function CallProvider({ children }) {
  const { socket } = useSocket();
  const { currentUser } = useAuth();

  // 'idle' | 'outgoing' | 'incoming' | 'active'
  const [callState, setCallState] = useState("idle");
  const [callType, setCallType] = useState("video"); // 'video' | 'audio'
  const [remoteUser, setRemoteUser] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);

  const callIdRef = useRef(null);
  const peerIdRef = useRef(null);
  const isCallerRef = useRef(false);
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const pendingCandidatesRef = useRef([]);

  const cleanup = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    pendingCandidatesRef.current = [];
    callIdRef.current = null;
    peerIdRef.current = null;
    isCallerRef.current = false;
    setLocalStream(null);
    setRemoteStream(null);
    setRemoteUser(null);
    setCallState("idle");
    setIsMuted(false);
    setIsCameraOff(false);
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

    // Note: RTCPeerConnection.connectionState isn't reliably supported
    // across all browsers, so the UI doesn't gate on it — callState flips
    // to "active" as soon as both sides have exchanged SDP (see acceptCall
    // and the call_answer handler below). This just logs for diagnostics.
    pc.onconnectionstatechange = () => {
      console.log("Call connection state:", pc.connectionState);
    };
    pc.oniceconnectionstatechange = () => {
      console.log("Call ICE connection state:", pc.iceConnectionState);
    };

    return pc;
  }, [socket]);

  const getLocalMedia = useCallback(async (type) => {
    const constraints =
      type === "video"
        ? { video: true, audio: true }
        : { video: false, audio: true };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    localStreamRef.current = stream;
    setLocalStream(stream);
    return stream;
  }, []);

  const startCall = useCallback(
    (targetUser, type) => {
      if (!socket || callState !== "idle" || callIdRef.current) return;

      const callId = `${currentUser._id}-${Date.now()}`;
      callIdRef.current = callId;
      peerIdRef.current = targetUser._id;
      isCallerRef.current = true;
      setCallType(type);
      setRemoteUser(targetUser);
      setCallState("outgoing");

      socket.emit("call_invite", {
        targetUserId: targetUser._id,
        callType: type,
        callId,
        callerProfile: {
          username: currentUser.username,
          avatar: currentUser.avatar,
        },
      });
    },
    [socket, callState, currentUser],
  );

  const acceptCall = useCallback(async () => {
    if (pcRef.current) return; // already accepting/accepted, or call already ended

    const targetUserId = peerIdRef.current;
    const callId = callIdRef.current;

    try {
      const pc = createPeerConnection();
      pcRef.current = pc;
      const stream = await getLocalMedia(callType);

      // The call may have been ended while getUserMedia was pending.
      if (pcRef.current !== pc) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      socket.emit("call_answer", { targetUserId, callId });
      setCallState("active");
    } catch (error) {
      console.error("Failed to accept call:", error);
      toast.error("Could not access camera/microphone");
      if (targetUserId) {
        socket.emit("call_reject", { targetUserId, callId });
      }
      cleanup();
    }
  }, [callType, createPeerConnection, getLocalMedia, socket, cleanup]);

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

  useEffect(() => {
    if (!socket) return;

    const handleInvite = (data) => {
      if (callState !== "idle") {
        // Already in a call; let the server-side busy check handle it,
        // but also guard client-side.
        socket.emit("call_reject", {
          targetUserId: data.callerId,
          callId: data.callId,
        });
        return;
      }
      callIdRef.current = data.callId;
      peerIdRef.current = data.callerId;
      isCallerRef.current = false;
      setCallType(data.callType);
      setRemoteUser({ _id: data.callerId, ...data.callerProfile });
      setCallState("incoming");
    };

    const handleAnswer = async () => {
      if (pcRef.current) return; // already handled (duplicate event)
      // Callee accepted (UI-level) — caller now creates the offer.
      try {
        const pc = createPeerConnection();
        pcRef.current = pc;
        const stream = await getLocalMedia(callType);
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

  const value = {
    callState,
    callType,
    remoteUser,
    localStream,
    remoteStream,
    isMuted,
    isCameraOff,
    startCall,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleCamera,
  };

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}
