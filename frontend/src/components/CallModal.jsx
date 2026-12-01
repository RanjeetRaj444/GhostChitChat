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

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localStream;
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = remoteStream;
  }, [remoteStream]);

  if (callState === "idle") return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-neutral-950 z-[200] flex flex-col"
      >
        {/* Audio element always rendered so voice calls still play sound */}
        <audio ref={remoteAudioRef} autoPlay className="hidden" />

        {callType === "video" && callState === "active" ? (
          <div className="relative flex-1 bg-black">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="w-full h-full object-contain"
            />
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className="absolute bottom-24 right-4 w-32 h-44 sm:w-40 sm:h-52 rounded-2xl object-cover border-2 border-white/20 shadow-2xl"
            />
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-white">
            <img
              src={remoteUser?.avatar || "/default-avatar.svg"}
              alt={remoteUser?.username}
              className="w-28 h-28 rounded-full object-cover mb-4 shadow-2xl"
            />
            <h2 className="text-2xl font-bold">{remoteUser?.username}</h2>
            <p className="text-white/60 mt-2 text-sm">
              {callState === "outgoing" && "Calling..."}
              {callState === "incoming" &&
                `Incoming ${callType === "video" ? "video" : "voice"} call...`}
              {callState === "active" && "Voice call"}
            </p>
          </div>
        )}

        <div className="pb-10 pt-6 px-6 flex items-center justify-center gap-6">
          {callState === "incoming" ? (
            <>
              <button
                onClick={rejectCall}
                className="w-16 h-16 rounded-full bg-error-600 hover:bg-error-700 text-white flex items-center justify-center shadow-xl transition-colors"
                aria-label="Decline"
              >
                <FaPhoneSlash className="w-6 h-6" />
              </button>
              <button
                onClick={acceptCall}
                className="w-16 h-16 rounded-full bg-success-600 hover:bg-success-700 text-white flex items-center justify-center shadow-xl transition-colors animate-pulse"
                aria-label="Accept"
              >
                <FaPhone className="w-6 h-6" />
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
                  {callType === "video" && (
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
