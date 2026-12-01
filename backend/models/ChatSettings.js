import mongoose from "mongoose";

const chatSettingsSchema = new mongoose.Schema(
  {
    scope: {
      type: String,
      enum: ["private", "group"],
      required: true,
    },
    key: {
      // private: sorted "userIdA_userIdB"; group: the groupId
      type: String,
      required: true,
    },
    disappearingDuration: {
      type: String,
      enum: ["off", "24h", "7d", "90d"],
      default: "off",
    },
  },
  {
    timestamps: true,
  },
);

chatSettingsSchema.index({ scope: 1, key: 1 }, { unique: true });

chatSettingsSchema.statics.makePrivateKey = function (userIdA, userIdB) {
  return [userIdA.toString(), userIdB.toString()].sort().join("_");
};

chatSettingsSchema.statics.durationToMs = function (duration) {
  const map = {
    "24h": 24 * 60 * 60 * 1000,
    "7d": 7 * 24 * 60 * 60 * 1000,
    "90d": 90 * 24 * 60 * 60 * 1000,
  };
  return map[duration] || null;
};

const ChatSettings = mongoose.model("ChatSettings", chatSettingsSchema);

export default ChatSettings;
