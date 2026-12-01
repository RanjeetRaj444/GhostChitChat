import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { FaTimes, FaStar } from "react-icons/fa";

function GlobalStarredModal({
  onClose,
  onFetch,
  onJumpToPrivate,
  onJumpToGroup,
  currentUserId,
}) {
  const [messages, setMessages] = useState(null);

  useEffect(() => {
    let cancelled = false;
    onFetch().then((data) => {
      if (!cancelled) setMessages(data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleClick = (msg) => {
    if (msg._scope === "group") {
      onJumpToGroup(msg.group);
    } else {
      const otherUser =
        msg.sender?._id === currentUserId ? msg.receiver : msg.sender;
      onJumpToPrivate(otherUser);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-neutral-800 rounded-xl shadow-xl w-[95%] sm:w-full max-w-lg max-h-[80vh] flex flex-col animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b border-neutral-200 dark:border-neutral-700">
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            Starred Messages
          </h2>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-700 text-neutral-500 dark:text-neutral-400 transition-colors"
          >
            <FaTimes className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-2">
          {messages === null && (
            <div className="py-12 text-center text-neutral-400 text-sm">Loading...</div>
          )}
          {messages?.length === 0 && (
            <div className="py-12 text-center text-neutral-400 text-sm">
              No starred messages yet
            </div>
          )}
          {messages?.map((msg) => (
            <motion.button
              key={msg._id}
              onClick={() => handleClick(msg)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="w-full text-left p-3 rounded-xl bg-neutral-50 dark:bg-neutral-700/30 hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-primary-600 dark:text-primary-400">
                  {msg._scope === "group"
                    ? msg.group?.name
                    : msg.sender?.username}
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-neutral-400">
                    {new Date(msg.createdAt).toLocaleDateString()}
                  </span>
                  <FaStar className="w-3 h-3 text-yellow-400" />
                </div>
              </div>
              <p className="text-sm text-neutral-700 dark:text-neutral-300 truncate">
                {msg.content ||
                  (msg.messageType === "image"
                    ? "📷 Image"
                    : msg.messageType === "video"
                      ? "🎥 Video"
                      : msg.messageType === "audio"
                        ? "🎵 Audio"
                        : "📄 Document")}
              </p>
            </motion.button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default GlobalStarredModal;
