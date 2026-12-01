import { useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  FaPhone,
  FaPhoneSlash,
  FaVideo,
  FaVideoSlash,
  FaMicrophone,
  FaMicrophoneSlash,
} from "react-icons/fa";
import { useCall } from "../contexts/CallContext";

function CallModal() {
  const {
    callState,
    callType,
    remoteUser,
    localStream,
    remoteStream,
    isMuted,
    isCameraOff,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleCamera,
  } = useCall();

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);

  // These refs point at <video>/<audio> elements that are ALWAYS mounted
  // (never conditionally rendered), so attaching a stream here is reliable
  // no matter which call phase (outgoing/incoming/active) we're in.
  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localStream;
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = remoteStream;
  }, [remoteStream]);

  if (callState === "idle") return null;

  const isVideoCall = callType === "video";
  const isRinging = callState === "outgoing" || callState === "incoming";

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-gradient-to-b from-neutral-900 via-neutral-950 to-black z-[200] flex flex-col"
      >
        {/* Audio always plays, regardless of whether the video grid is shown */}
        <audio ref={remoteAudioRef} autoPlay className="hidden" />

        {/* Remote video fills the screen once active; stays mounted (just
            invisible) the rest of the time so the stream-attach effect
            above never targets a stale/unmounted node. */}
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className={`absolute inset-0 w-full h-full object-cover bg-black ${
            isVideoCall && callState === "active" ? "block" : "hidden"
          }`}
        />

        {/* Caller/callee identity header */}
        {(!isVideoCall || callState !== "active") && (
          <div className="flex-1 flex flex-col items-center justify-center text-white relative z-10">
            <div className="relative mb-5">
              {isRinging && (
                <span className="absolute inset-0 rounded-full bg-primary-500/40 animate-ping" />
              )}
              <img
                src={remoteUser?.avatar || "/default-avatar.svg"}
                alt={remoteUser?.username}
                className="relative w-28 h-28 rounded-full object-cover shadow-2xl ring-4 ring-white/10"
              />
            </div>
            <h2 className="text-2xl font-bold tracking-tight">
              {remoteUser?.username}
            </h2>
            <p className="text-white/50 mt-2 text-sm font-medium">
              {callState === "outgoing" &&
                `${isVideoCall ? "Video calling" : "Calling"}...`}
              {callState === "incoming" &&
                `Incoming ${isVideoCall ? "video call" : "call"}`}
              {callState === "active" && "Voice call"}
            </p>
          </div>
        )}

        {/* Video call: thin header bar over the remote video once active */}
        {isVideoCall && callState === "active" && (
          <div className="relative z-10 px-5 pt-5">
            <div className="inline-flex items-center gap-2 bg-black/40 backdrop-blur-sm rounded-full px-3 py-1.5">
              <img
                src={remoteUser?.avatar || "/default-avatar.svg"}
                alt=""
                className="w-6 h-6 rounded-full object-cover"
              />
              <span className="text-white text-sm font-semibold">
                {remoteUser?.username}
              </span>
            </div>
          </div>
        )}

        {/* Local self-preview. Camera isn't requested until the call is
            answered (consistent with only asking for media permissions
            when actually needed), so this has nothing to show until
            callState is "active". */}
        <video
          ref={localVideoRef}
          autoPlay
          playsInline
          muted
          className={`absolute ${
            callState === "active"
              ? "bottom-28 right-4 w-28 h-40 sm:w-36 sm:h-48"
              : "bottom-40 left-1/2 -translate-x-1/2 w-36 h-48"
          } rounded-2xl object-cover border-2 border-white/20 shadow-2xl z-20 transition-all duration-300 ${
            isVideoCall && !isCameraOff && localStream ? "block" : "hidden"
          }`}
        />

        {/* Controls */}
        <div className="relative z-10 pb-10 pt-6 px-6 flex items-center justify-center gap-5">
          {callState === "incoming" ? (
            <>
              <button
                onClick={rejectCall}
                className="flex flex-col items-center gap-2"
              >
                <span className="w-16 h-16 rounded-full bg-error-600 hover:bg-error-700 text-white flex items-center justify-center shadow-xl transition-colors">
                  <FaPhoneSlash className="w-6 h-6" />
                </span>
                <span className="text-xs text-white/60 font-medium">Decline</span>
              </button>
              <button
                onClick={acceptCall}
                className="flex flex-col items-center gap-2"
              >
                <span className="w-16 h-16 rounded-full bg-success-600 hover:bg-success-700 text-white flex items-center justify-center shadow-xl transition-colors animate-pulse">
                  <FaPhone className="w-6 h-6" />
                </span>
                <span className="text-xs text-white/60 font-medium">Accept</span>
              </button>
            </>
          ) : (
            <>
              {callState === "active" && (
                <>
                  <button
                    onClick={toggleMute}
                    className={`w-14 h-14 rounded-full flex items-center justify-center shadow-xl transition-colors ${
                      isMuted
                        ? "bg-white text-neutral-900"
                        : "bg-white/10 text-white hover:bg-white/20"
                    }`}
                    aria-label="Toggle mute"
                  >
                    {isMuted ? (
                      <FaMicrophoneSlash className="w-5 h-5" />
                    ) : (
                      <FaMicrophone className="w-5 h-5" />
                    )}
                  </button>
                  {isVideoCall && (
                    <button
                      onClick={toggleCamera}
                      className={`w-14 h-14 rounded-full flex items-center justify-center shadow-xl transition-colors ${
                        isCameraOff
                          ? "bg-white text-neutral-900"
                          : "bg-white/10 text-white hover:bg-white/20"
                      }`}
                      aria-label="Toggle camera"
                    >
                      {isCameraOff ? (
                        <FaVideoSlash className="w-5 h-5" />
                      ) : (
                        <FaVideo className="w-5 h-5" />
                      )}
                    </button>
                  )}
                </>
              )}
              <button
                onClick={endCall}
                className="w-16 h-16 rounded-full bg-error-600 hover:bg-error-700 text-white flex items-center justify-center shadow-xl transition-colors"
                aria-label="End call"
              >
                <FaPhoneSlash className="w-6 h-6" />
              </button>
            </>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

export default CallModal;
