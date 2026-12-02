import { useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  FaPhone,
  FaPhoneSlash,
  FaVideo,
  FaVideoSlash,
  FaMicrophone,
  FaMicrophoneSlash,
  FaSyncAlt,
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
    hasCamera,
    mediaError,
    lobbyRole,
    openLobbyForIncomingCall,
    confirmLobby,
    cancelLobby,
    rejectCall,
    endCall,
    toggleMute,
    toggleCamera,
    flipCamera,
  } = useCall();

  const remoteAudioRef = useRef(null);

  // The local video preview is rendered as two DIFFERENT <video> elements
  // depending on call phase (a big lobby preview vs. a small in-call PIP) —
  // they mount/unmount as the UI switches between them. A plain effect keyed
  // on `localStream` would miss the newly-mounted element whenever the
  // stream reference itself hasn't changed (exactly the bug that showed up
  // once already). A callback ref re-fires on every mount AND whenever its
  // own identity changes, so keying it on `stream` makes it re-attach in
  // both cases, independent of which physical <video> node is on screen.
  const useStreamRef = (stream) =>
    useCallback(
      (node) => {
        if (node) {
          node.srcObject = stream;
          node.play().catch(() => {});
        }
      },
      [stream],
    );

  const localPreviewRef = useStreamRef(localStream);
  const localPipRef = useStreamRef(localStream);
  const remoteVideoCallbackRef = useStreamRef(remoteStream);

  useEffect(() => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream;
      if (remoteStream) remoteAudioRef.current.play().catch(() => {});
    }
  }, [remoteStream]);

  if (callState === "idle") return null;

  const isVideoCall = callType === "video" && hasCamera;
  const isRinging = callState === "outgoing" || callState === "incoming";

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-gradient-to-b from-neutral-900 via-neutral-950 to-black z-[200] flex flex-col"
      >
        <audio ref={remoteAudioRef} autoPlay className="hidden" />

        {/* Remote video fills the screen once active; stays mounted (just
            invisible) the rest of the time so the stream-attach effect
            above never targets a stale/unmounted node. object-contain (not
            object-cover) so the real camera frame is shown, not cropped. */}
        <video
          ref={remoteVideoCallbackRef}
          autoPlay
          playsInline
          className={`absolute inset-0 w-full h-full object-contain bg-black ${
            isVideoCall && callState === "active" ? "block" : "hidden"
          }`}
        />

        {callState === "incoming" ? (
          <div className="flex-1 flex flex-col items-center justify-center text-white relative z-10">
            <div className="relative mb-5">
              <span className="absolute inset-0 rounded-full bg-primary-500/40 animate-ping" />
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
              Incoming {callType === "video" ? "video call" : "call"}
            </p>
          </div>
        ) : callState === "lobby" ? (
          <div className="flex-1 flex flex-col items-center justify-center text-white relative z-10 px-6">
            <h2 className="text-xl font-bold mb-1">
              {lobbyRole === "callee"
                ? `Ready to join ${remoteUser?.username}?`
                : `Call ${remoteUser?.username}?`}
            </h2>
            <p className="text-white/50 text-sm mb-6">
              Check your camera and microphone before you continue
            </p>

            <div className="relative w-full max-w-sm aspect-video bg-neutral-800 rounded-2xl overflow-hidden shadow-2xl mb-6">
              {isVideoCall && !isCameraOff ? (
                <video
                  ref={localPreviewRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover -scale-x-100"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <img
                    src={remoteUser?.avatar || "/default-avatar.svg"}
                    alt=""
                    className="w-20 h-20 rounded-full object-cover opacity-60"
                  />
                </div>
              )}
              {!hasCamera && callType === "video" && (
                <div className="absolute bottom-2 left-2 right-2 bg-black/60 rounded-lg px-2 py-1 text-[11px] text-center">
                  No camera detected — joining with audio only
                </div>
              )}
            </div>

            {mediaError && (
              <p className="text-error-400 text-xs mb-4 text-center max-w-sm">
                {mediaError}
              </p>
            )}

            <div className="flex items-center gap-4 mb-8">
              <button
                onClick={toggleMute}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                  isMuted
                    ? "bg-white text-neutral-900"
                    : "bg-white/10 text-white hover:bg-white/20"
                }`}
                aria-label="Toggle mute"
              >
                {isMuted ? (
                  <FaMicrophoneSlash className="w-4 h-4" />
                ) : (
                  <FaMicrophone className="w-4 h-4" />
                )}
              </button>
              {hasCamera && (
                <button
                  onClick={toggleCamera}
                  className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors ${
                    isCameraOff
                      ? "bg-white text-neutral-900"
                      : "bg-white/10 text-white hover:bg-white/20"
                  }`}
                  aria-label="Toggle camera"
                >
                  {isCameraOff ? (
                    <FaVideoSlash className="w-4 h-4" />
                  ) : (
                    <FaVideo className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 w-full max-w-sm">
              <button
                onClick={cancelLobby}
                className="flex-1 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={confirmLobby}
                disabled={!localStream}
                className="flex-1 py-3 rounded-xl bg-success-600 hover:bg-success-700 text-white font-semibold transition-colors disabled:opacity-50"
              >
                {lobbyConfirmLabel(callType, lobbyRole === "callee")}
              </button>
            </div>
          </div>
        ) : (
          <>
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
                    `${callType === "video" ? "Video calling" : "Calling"}...`}
                  {callState === "active" && "Voice call"}
                </p>
              </div>
            )}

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
          </>
        )}

        {/* Local self-preview during the active call (lobby has its own
            larger preview above). */}
        {callState === "active" && (
          <video
            ref={localPipRef}
            autoPlay
            playsInline
            muted
            className={`absolute bottom-28 right-4 w-28 h-40 sm:w-36 sm:h-48 rounded-2xl object-cover -scale-x-100 border-2 border-white/20 shadow-2xl z-20 transition-all duration-300 ${
              isVideoCall && !isCameraOff && localStream ? "block" : "hidden"
            }`}
          />
        )}

        {/* Controls */}
        {callState !== "lobby" && (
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
                  <span className="text-xs text-white/60 font-medium">
                    Decline
                  </span>
                </button>
                <button
                  onClick={openLobbyForIncomingCall}
                  className="flex flex-col items-center gap-2"
                >
                  <span className="w-16 h-16 rounded-full bg-success-600 hover:bg-success-700 text-white flex items-center justify-center shadow-xl transition-colors animate-pulse">
                    <FaPhone className="w-6 h-6" />
                  </span>
                  <span className="text-xs text-white/60 font-medium">
                    Accept
                  </span>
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
                    {hasCamera && (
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
                    {isVideoCall && !isCameraOff && (
                      <button
                        onClick={flipCamera}
                        className="w-14 h-14 rounded-full flex items-center justify-center shadow-xl bg-white/10 text-white hover:bg-white/20 transition-colors"
                        aria-label="Flip camera"
                      >
                        <FaSyncAlt className="w-5 h-5" />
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
        )}
      </motion.div>
    </AnimatePresence>
  );
}

function lobbyConfirmLabel(callType, isCallee) {
  if (isCallee) return "Join Call";
  return callType === "video" ? "Start Video Call" : "Start Call";
}

export default CallModal;
