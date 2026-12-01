// Maps userId => Set of socketIds
const connectedUsers = new Map();

// Maps `${senderId}-${receiverId}` => true (typing status)
const typingUsers = new Map();

// Maps userId => { peerId, callId } for an active/ringing 1:1 call
const activeCalls = new Map();

// Maps callId => { callerId, calleeId, callType, status, invitedAt, answeredAt }
const callRecords = new Map();

const RING_TIMEOUT_MS = 45 * 1000;

import jwt from "jsonwebtoken";
import Message from "./models/Message.js";
import User from "./models/User.js";

// Persists a call as a message in the chat history (like WhatsApp/Instagram
// "Voice call, 2:34" / "Missed voice call" entries) and pushes it live to
// both participants' open chat windows.
const logCallMessage = async (io, callId, callStatus) => {
  const record = callRecords.get(callId);
  callRecords.delete(callId);
  if (!record) return;
  clearTimeout(record.timeoutHandle);

  const duration =
    callStatus === "completed" && record.answeredAt
      ? Math.round((Date.now() - record.answeredAt) / 1000)
      : 0;

  try {
    const message = new Message({
      sender: record.callerId,
      receiver: record.calleeId,
      content: "",
      messageType: "call",
      callType: record.callType,
      callStatus,
      callDuration: duration,
    });
    await message.save();
    await message.populate("sender", "username avatar");
    await message.populate("receiver", "username avatar");

    await User.findByIdAndUpdate(record.callerId, {
      $addToSet: { contacts: record.calleeId },
    });
    await User.findByIdAndUpdate(record.calleeId, {
      $addToSet: { contacts: record.callerId },
    });

    [record.callerId, record.calleeId].forEach((userId) => {
      const sockets = connectedUsers.get(userId);
      if (sockets) {
        sockets.forEach((sockId) =>
          io.to(sockId).emit("call_log_message", message),
        );
      }
    });
  } catch (error) {
    console.error("Failed to log call message:", error);
  }
};

export const socketHandler = (io) => {
  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error("Authentication required"));
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      socket.userId = decoded.id;
      next();
    } catch (error) {
      next(new Error("Authentication failed"));
    }
  });

  io.on("connection", (socket) => {
    console.log("New client connected", socket.id);

    socket.on("user_login", () => {
      const userId = socket.userId;
      if (!connectedUsers.has(userId)) {
        connectedUsers.set(userId, new Set());
      }
      connectedUsers.get(userId).add(socket.id);

      console.log(`User ${userId} connected on socket ${socket.id}`);

      // Broadcast online status
      io.emit("user_status", { userId, status: "online" });

      // Send online users list to this socket
      socket.emit("online_users", [...connectedUsers.keys()]);
    });

    socket.on("private_message", (data) => {
      const {
        receiverId,
        message,
        senderId,
        timestamp,
        messageType,
        imageUrl,
        replyTo,
      } = data;
      const receiverSockets = connectedUsers.get(receiverId);

      // Clear typing indicator on message send
      const typingKey = `${senderId}-${receiverId}`;
      if (typingUsers.has(typingKey)) {
        typingUsers.delete(typingKey);
        if (receiverSockets) {
          receiverSockets.forEach((sockId) =>
            io
              .to(sockId)
              .emit("typing_status", { userId: senderId, isTyping: false }),
          );
        }
      }

      // Send message to receiver if online
      if (receiverSockets) {
        receiverSockets.forEach((sockId) =>
          io.to(sockId).emit("private_message", {
            senderId,
            receiverId,
            message,
            timestamp,
            messageType,
            imageUrl,
            replyTo,
            senderProfile: data.senderProfile,
            messageId: data.messageId,
          }),
        );
      }

      // Confirm delivery to sender
      socket.emit("message_delivered", {
        messageId: data.messageId,
        receiverId,
        delivered: !!receiverSockets,
      });
    });

    socket.on("typing", (data) => {
      const { senderId, receiverId, isTyping } = data;
      const typingKey = `${senderId}-${receiverId}`;

      if (isTyping) {
        typingUsers.set(typingKey, true);
      } else {
        typingUsers.delete(typingKey);
      }

      const receiverSockets = connectedUsers.get(receiverId);
      if (receiverSockets) {
        receiverSockets.forEach((sockId) =>
          io.to(sockId).emit("typing_status", { userId: senderId, isTyping }),
        );
      }
    });

    socket.on("mark_read", async (data) => {
      const { senderId, receiverId } = data;
      // senderId is the person who SENT the messages (User B)
      // receiverId is the person READING them (User A, current socket)

      const reader = await User.findById(receiverId).select(
        "readReceiptsEnabled",
      );
      if (reader && reader.readReceiptsEnabled === false) {
        return; // Reader has disabled read receipts; don't tell the sender.
      }

      const senderSockets = connectedUsers.get(senderId);
      if (senderSockets) {
        senderSockets.forEach((sockId) =>
          io.to(sockId).emit("messages_read_update", {
            by: receiverId,
            readAt: new Date().toISOString(),
          }),
        );
      }
    });

    // ==================== REACTION EVENTS ====================

    socket.on("message_reaction", (data) => {
      const { messageId, emoji, userId, receiverId, username, action } = data;
      const senderId = socket.userId;

      // Notify both participants for multi-device sync
      [receiverId, senderId].forEach((id) => {
        if (!id) return;
        const sockets = connectedUsers.get(id);
        if (sockets) {
          sockets.forEach((sockId) => {
            io.to(sockId).emit("message_reaction_update", {
              messageId,
              emoji,
              userId,
              username,
              action,
            });
          });
        }
      });
    });

    // ==================== DELETE EVENTS ====================

    socket.on("message_deleted", (data) => {
      const { messageId, receiverId, deleteType } = data;
      const senderId = socket.userId;

      if (deleteType === "everyone") {
        // Notify both participants
        [receiverId, senderId].forEach((id) => {
          if (!id) return;
          const sockets = connectedUsers.get(id);
          if (sockets) {
            sockets.forEach((sockId) => {
              io.to(sockId).emit("message_deleted_update", {
                messageId,
                deleteType,
              });
            });
          }
        });
      }
    });

    // ==================== EDIT EVENTS ====================

    socket.on("message_edited", (data) => {
      const { messageId, content, receiverId, editedAt } = data;
      const senderId = socket.userId;

      // Notify both participants
      [receiverId, senderId].forEach((id) => {
        if (!id) return;
        const sockets = connectedUsers.get(id);
        if (sockets) {
          sockets.forEach((sockId) => {
            io.to(sockId).emit("message_edited_update", {
              messageId,
              content,
              editedAt,
            });
          });
        }
      });
    });

    // ==================== GROUP EVENTS ====================

    // Join a group room
    socket.on("join_group", (groupId) => {
      socket.join(`group:${groupId}`);
      console.log(`Socket ${socket.id} joined group:${groupId}`);
    });

    // Leave a group room
    socket.on("leave_group", (groupId) => {
      socket.leave(`group:${groupId}`);
      console.log(`Socket ${socket.id} left group:${groupId}`);
    });

    // Handle group message
    socket.on("group_message", (data) => {
      const {
        groupId,
        message,
        senderId,
        timestamp,
        senderProfile,
        messageId,
        messageType,
        imageUrl,
        replyTo,
      } = data;

      // Broadcast to all members in the group room (including sender for confirmation)
      io.to(`group:${groupId}`).emit("group_message", {
        groupId,
        senderId,
        message,
        timestamp,
        senderProfile,
        messageId,
        messageType,
        imageUrl,
        replyTo,
      });
    });

    // Handle group typing indicator
    socket.on("group_typing", (data) => {
      const { groupId, senderId, isTyping, senderName } = data;

      // Broadcast to other members in the group (exclude sender)
      socket.to(`group:${groupId}`).emit("group_typing_status", {
        groupId,
        userId: senderId,
        isTyping,
        senderName,
      });
    });

    // Mark group messages as read
    socket.on("group_mark_read", async (data) => {
      const { groupId, userId } = data;

      const reader = await User.findById(userId).select(
        "readReceiptsEnabled",
      );
      if (reader && reader.readReceiptsEnabled === false) {
        return; // Reader has disabled read receipts; don't notify the group.
      }

      // Notify other members that this user has read messages
      socket.to(`group:${groupId}`).emit("group_messages_read", {
        groupId,
        userId,
        readAt: new Date().toISOString(),
      });
    });

    // Group message reaction
    socket.on("group_message_reaction", (data) => {
      const { groupId, messageId, emoji, userId, username, action } = data;

      // Broadcast reaction to all group members
      io.to(`group:${groupId}`).emit("group_message_reaction_update", {
        messageId,
        emoji,
        userId,
        username,
        action,
      });
    });

    // Group message deleted
    socket.on("group_message_deleted", (data) => {
      const { groupId, messageId, deleteType } = data;

      if (deleteType === "everyone") {
        io.to(`group:${groupId}`).emit("group_message_deleted_update", {
          messageId,
          deleteType,
        });
      }
    });

    // Group message edited
    socket.on("group_message_edited", (data) => {
      const { groupId, messageId, content, editedAt } = data;

      io.to(`group:${groupId}`).emit("group_message_edited_update", {
        messageId,
        content,
        editedAt,
      });
    });

    // ==================== 1:1 CALL SIGNALING ====================
    // All events are relayed via the connectedUsers map, same pattern as
    // private_message. The server never inspects SDP/ICE payloads.

    socket.on("call_invite", (data) => {
      const { targetUserId, callType, callId, callerProfile } = data;
      const callerId = socket.userId;
      const targetSockets = connectedUsers.get(targetUserId);

      if (!targetSockets || targetSockets.size === 0) {
        socket.emit("call_unavailable", { callId, targetUserId });
        return;
      }
      if (activeCalls.has(callerId) || activeCalls.has(targetUserId)) {
        socket.emit("call_busy", { callId, targetUserId });
        return;
      }

      activeCalls.set(callerId, { peerId: targetUserId, callId });
      activeCalls.set(targetUserId, { peerId: callerId, callId });

      const timeoutHandle = setTimeout(() => {
        const record = callRecords.get(callId);
        if (!record || record.status !== "ringing") return; // already handled

        activeCalls.delete(callerId);
        activeCalls.delete(targetUserId);
        logCallMessage(io, callId, "missed");

        [callerId, targetUserId].forEach((uid) => {
          const sockets = connectedUsers.get(uid);
          if (sockets) {
            sockets.forEach((sockId) =>
              io.to(sockId).emit("call_end", { callId }),
            );
          }
        });
      }, RING_TIMEOUT_MS);

      callRecords.set(callId, {
        callerId,
        calleeId: targetUserId,
        callType,
        status: "ringing",
        invitedAt: Date.now(),
        answeredAt: null,
        timeoutHandle,
      });

      targetSockets.forEach((sockId) =>
        io.to(sockId).emit("call_invite", {
          callId,
          callType,
          callerId,
          callerProfile,
        }),
      );
    });

    socket.on("call_answer", (data) => {
      const { targetUserId, callId } = data;
      const record = callRecords.get(callId);
      if (record) {
        record.status = "active";
        record.answeredAt = Date.now();
        clearTimeout(record.timeoutHandle);
      }
      const targetSockets = connectedUsers.get(targetUserId);
      if (targetSockets) {
        targetSockets.forEach((sockId) =>
          io.to(sockId).emit("call_answer", { callId, calleeId: socket.userId }),
        );
      }
    });

    socket.on("call_reject", (data) => {
      const { targetUserId, callId } = data;
      activeCalls.delete(socket.userId);
      activeCalls.delete(targetUserId);
      logCallMessage(io, callId, "declined");
      const targetSockets = connectedUsers.get(targetUserId);
      if (targetSockets) {
        targetSockets.forEach((sockId) =>
          io.to(sockId).emit("call_reject", { callId }),
        );
      }
    });

    socket.on("call_end", (data) => {
      const { targetUserId, callId } = data;
      activeCalls.delete(socket.userId);
      activeCalls.delete(targetUserId);
      const record = callRecords.get(callId);
      logCallMessage(io, callId, record?.status === "active" ? "completed" : "missed");
      const targetSockets = connectedUsers.get(targetUserId);
      if (targetSockets) {
        targetSockets.forEach((sockId) =>
          io.to(sockId).emit("call_end", { callId }),
        );
      }
    });

    socket.on("call_offer", (data) => {
      const { targetUserId, callId, sdp } = data;
      const targetSockets = connectedUsers.get(targetUserId);
      if (targetSockets) {
        targetSockets.forEach((sockId) =>
          io.to(sockId).emit("call_offer", { callId, sdp, callerId: socket.userId }),
        );
      }
    });

    socket.on("call_answer_sdp", (data) => {
      const { targetUserId, callId, sdp } = data;
      const targetSockets = connectedUsers.get(targetUserId);
      if (targetSockets) {
        targetSockets.forEach((sockId) =>
          io.to(sockId).emit("call_answer_sdp", { callId, sdp }),
        );
      }
    });

    socket.on("call_ice_candidate", (data) => {
      const { targetUserId, callId, candidate } = data;
      const targetSockets = connectedUsers.get(targetUserId);
      if (targetSockets) {
        targetSockets.forEach((sockId) =>
          io.to(sockId).emit("call_ice_candidate", { callId, candidate }),
        );
      }
    });

    socket.on("disconnect", () => {
      console.log("Client disconnected", socket.id);

      for (const [userId, sockets] of connectedUsers.entries()) {
        if (sockets.has(socket.id)) {
          sockets.delete(socket.id);
          if (sockets.size === 0) {
            connectedUsers.delete(userId);
            console.log(`User ${userId} went offline`);
            io.emit("user_status", { userId, status: "offline" });

            // End any active/ringing call this user was part of
            const call = activeCalls.get(userId);
            if (call) {
              activeCalls.delete(userId);
              activeCalls.delete(call.peerId);
              const record = callRecords.get(call.callId);
              logCallMessage(
                io,
                call.callId,
                record?.status === "active" ? "completed" : "missed",
              );
              const peerSockets = connectedUsers.get(call.peerId);
              if (peerSockets) {
                peerSockets.forEach((sockId) =>
                  io.to(sockId).emit("call_end", { callId: call.callId }),
                );
              }
            }

            // Clear typing indicators for this user
            for (const key of typingUsers.keys()) {
              if (key.startsWith(`${userId}-`)) {
                const receiverId = key.split("-")[1];
                const receiverSockets = connectedUsers.get(receiverId);
                if (receiverSockets) {
                  receiverSockets.forEach((sockId) =>
                    io
                      .to(sockId)
                      .emit("typing_status", { userId, isTyping: false }),
                  );
                }
                typingUsers.delete(key);
              }
            }
          }
          break;
        }
      }
    });
  });
};
