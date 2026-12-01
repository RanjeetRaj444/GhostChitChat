import ChatSettings from "../models/ChatSettings.js";

export const getExpiresAtForPrivateChat = async (userIdA, userIdB) => {
  const key = ChatSettings.makePrivateKey(userIdA, userIdB);
  const settings = await ChatSettings.findOne({ scope: "private", key });
  const durationMs = ChatSettings.durationToMs(settings?.disappearingDuration);
  return durationMs ? new Date(Date.now() + durationMs) : null;
};

export const getExpiresAtForGroupChat = async (groupId) => {
  const settings = await ChatSettings.findOne({ scope: "group", key: groupId });
  const durationMs = ChatSettings.durationToMs(settings?.disappearingDuration);
  return durationMs ? new Date(Date.now() + durationMs) : null;
};
